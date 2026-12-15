"""Deterministic agent loop with tool calls, retries and a step budget."""
from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from .errors import (
    InvalidDecisionError,
    StepLimitExceeded,
    ToolNotFoundError,
    TransientToolError,
)
from .models import (
    AgentResult,
    AgentState,
    FinalAnswer,
    Observation,
    ToolCall,
)
from .registry import ToolRegistry

Planner = Callable[[AgentState], ToolCall | FinalAnswer]


def _format_error(error: Exception) -> str:
    message = str(error)
    return f"{type(error).__name__}: {message}" if message else type(error).__name__


@dataclass(frozen=True)
class RetryPolicy:
    """How many total attempts a tool gets and the exponential backoff base."""

    max_attempts: int = 1
    base_delay: float = 0.0

    def __post_init__(self) -> None:
        if isinstance(self.max_attempts, bool) or not isinstance(self.max_attempts, int) or self.max_attempts < 1:
            raise ValueError("max_attempts must be a positive integer")
        if isinstance(self.base_delay, bool) or not isinstance(self.base_delay, (int, float)) or self.base_delay < 0:
            raise ValueError("base_delay must be a non-negative number")


class AgentRuntime:
    """A single-loop ReAct-style runtime with an injected planner."""

    def __init__(
        self,
        registry: ToolRegistry,
        *,
        max_steps: int = 8,
        retry_policy: RetryPolicy | None = None,
        sleep: Callable[[float], Any] | None = None,
    ) -> None:
        if not isinstance(registry, ToolRegistry):
            raise TypeError("registry must be a ToolRegistry")
        if isinstance(max_steps, bool) or not isinstance(max_steps, int) or max_steps < 1:
            raise ValueError("max_steps must be a positive integer")
        policy = RetryPolicy() if retry_policy is None else retry_policy
        if not isinstance(policy, RetryPolicy):
            raise TypeError("retry_policy must be a RetryPolicy")
        sleeper = time.sleep if sleep is None else sleep
        if not callable(sleeper):
            raise TypeError("sleep must be callable")
        self.registry = registry
        self.max_steps = max_steps
        self.retry_policy = policy
        self._sleep = sleeper

    def run(self, task: str, decide: Planner) -> AgentResult:
        """Run the planner loop until a FinalAnswer or the step budget is exceeded."""
        if not isinstance(task, str) or not task.strip():
            raise ValueError("task must be a non-empty string")
        if not callable(decide):
            raise TypeError("decide must be callable")

        observations: list[Observation] = []
        while True:
            state = AgentState(
                task=task,
                tools=self.registry.specs(),
                observations=tuple(observations),
            )
            decision = decide(state)
            if isinstance(decision, FinalAnswer):
                return AgentResult(
                    answer=decision.text,
                    observations=tuple(observations),
                    steps=len(observations),
                )
            if not isinstance(decision, ToolCall):
                raise InvalidDecisionError(
                    f"decide must return ToolCall or FinalAnswer, got {type(decision).__name__}",
                )
            if not isinstance(decision.arguments, Mapping):
                raise InvalidDecisionError("ToolCall.arguments must be a mapping")
            if len(observations) >= self.max_steps:
                raise StepLimitExceeded(
                    f"Agent exceeded the maximum of {self.max_steps} tool step(s)",
                )
            arguments = dict(decision.arguments)
            observations.append(self._execute(decision.name, arguments))

    def _execute(self, name: str, arguments: dict[str, Any]) -> Observation:
        try:
            spec = self.registry.get(name)
        except ToolNotFoundError as error:
            return Observation(
                tool_name=name,
                arguments=arguments,
                ok=False,
                error=_format_error(error),
                attempts=0,
            )

        attempts = 0
        while attempts < self.retry_policy.max_attempts:
            attempts += 1
            try:
                output = spec.handler(**arguments)
                return Observation(
                    tool_name=name,
                    arguments=arguments,
                    ok=True,
                    output=output,
                    attempts=attempts,
                )
            except TransientToolError as error:
                if attempts >= self.retry_policy.max_attempts:
                    return Observation(
                        tool_name=name,
                        arguments=arguments,
                        ok=False,
                        error=_format_error(error),
                        attempts=attempts,
                    )
                delay = self.retry_policy.base_delay * (2 ** (attempts - 1))
                if delay > 0:
                    self._sleep(delay)
            except Exception as error:  # A tool failure is data for the next planner step.
                return Observation(
                    tool_name=name,
                    arguments=arguments,
                    ok=False,
                    error=_format_error(error),
                    attempts=attempts,
                )

        # Defensive fallback; every loop iteration above returns.
        return Observation(
            tool_name=name,
            arguments=arguments,
            ok=False,
            error="Tool execution failed",
            attempts=attempts,
        )
