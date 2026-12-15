"""Value objects exchanged between the runtime and a planner."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

ToolHandler = Callable[..., Any]


@dataclass(frozen=True)
class ToolSpec:
    """One registered tool, created and validated by ToolRegistry."""

    name: str
    description: str
    handler: ToolHandler


@dataclass(frozen=True)
class ToolCall:
    """A planner decision to invoke a named tool with keyword arguments."""

    name: str
    arguments: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class FinalAnswer:
    """A planner decision to finish the run."""

    text: str


@dataclass(frozen=True)
class Observation:
    """The result of one attempted tool call."""

    tool_name: str
    arguments: dict[str, Any]
    ok: bool
    output: Any = None
    error: str | None = None
    attempts: int = 0


@dataclass(frozen=True)
class AgentState:
    """The read-only view of the run passed to a planner."""

    task: str
    tools: tuple[ToolSpec, ...]
    observations: tuple[Observation, ...]


@dataclass(frozen=True)
class AgentResult:
    """The final result of a completed run."""

    answer: str
    observations: tuple[Observation, ...]
    steps: int
