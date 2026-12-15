"""Unit tests for AgentRuntime: loop, planner protocol, retries and limits."""
from collections import UserDict
from types import MappingProxyType

import pytest

from mini_agent import (
    AgentRuntime,
    FinalAnswer,
    InvalidDecisionError,
    Observation,
    RetryPolicy,
    StepLimitExceeded,
    ToolCall,
    ToolError,
    ToolRegistry,
    TransientToolError,
)


def add(a, b):
    return a + b


def make_registry():
    registry = ToolRegistry()
    registry.register("add", "Add two numbers", add)
    return registry


class ScriptedPlanner:
    """Return preset decisions and record every state the planner receives."""

    def __init__(self, decisions):
        self._decisions = list(decisions)
        self.states = []

    def __call__(self, state):
        self.states.append(state)
        if not self._decisions:
            raise AssertionError("planner received an unexpected extra call")
        return self._decisions.pop(0)


class SilentError(Exception):
    """Exception whose message is empty."""


def test_run_executes_tool_and_returns_final_answer():
    registry = make_registry()
    runtime = AgentRuntime(registry)
    planner = ScriptedPlanner([ToolCall("add", {"a": 2, "b": 3}), FinalAnswer("5")])

    result = runtime.run("2+3", planner)

    assert result.answer == "5"
    assert result.steps == 1
    assert result.observations == (
        Observation(
            tool_name="add",
            arguments={"a": 2, "b": 3},
            ok=True,
            output=5,
            attempts=1,
        ),
    )
    assert result.observations[0].error is None


def test_planner_receives_state_before_and_after_tool_execution():
    registry = make_registry()
    runtime = AgentRuntime(registry)
    planner = ScriptedPlanner([ToolCall("add", {"a": 2, "b": 3}), FinalAnswer("5")])

    runtime.run("2+3", planner)

    first, second = planner.states
    assert first.task == "2+3"
    assert first.tools == registry.specs()
    assert isinstance(first.tools, tuple)
    assert first.observations == ()
    assert isinstance(first.observations, tuple)
    assert second.observations == (
        Observation(
            tool_name="add",
            arguments={"a": 2, "b": 3},
            ok=True,
            output=5,
            attempts=1,
        ),
    )
    assert second.observations[0].output == 5


def test_final_answer_without_tool_calls_returns_empty_observations():
    runtime = AgentRuntime(make_registry())

    result = runtime.run("task", ScriptedPlanner([FinalAnswer("nothing to do")]))

    assert result.answer == "nothing to do"
    assert result.observations == ()
    assert result.steps == 0


def test_successful_tool_can_return_none():
    registry = ToolRegistry()
    registry.register("noop", "Do nothing", lambda: None)
    runtime = AgentRuntime(registry)
    planner = ScriptedPlanner([ToolCall("noop"), FinalAnswer("done")])

    result = runtime.run("task", planner)

    observation = result.observations[0]
    assert observation.ok is True
    assert observation.output is None
    assert observation.error is None
    assert observation.attempts == 1


@pytest.mark.parametrize(
    "arguments",
    [MappingProxyType({"a": 4, "b": 5}), UserDict({"a": 4, "b": 5})],
    ids=["mapping-proxy", "user-dict"],
)
def test_tool_call_arguments_may_be_any_mapping_and_are_stored_as_dict(arguments):
    runtime = AgentRuntime(make_registry())
    planner = ScriptedPlanner([ToolCall("add", arguments), FinalAnswer("9")])

    result = runtime.run("4+5", planner)

    observation = result.observations[0]
    assert observation.arguments == {"a": 4, "b": 5}
    assert type(observation.arguments) is dict
    assert observation.output == 9


@pytest.mark.parametrize("arguments", [None, ["a", 1], "a=1", 5])
def test_tool_call_arguments_must_be_a_mapping(arguments):
    runtime = AgentRuntime(make_registry())
    planner = ScriptedPlanner([ToolCall("add", arguments)])

    with pytest.raises(InvalidDecisionError):
        runtime.run("task", planner)


def test_observation_arguments_are_a_defensive_copy():
    seen = {}

    def mutate(**kwargs):
        seen.update(kwargs)
        kwargs["a"] = 100
        return "mutated"

    registry = ToolRegistry()
    registry.register("mutate", "Mutate keyword arguments", mutate)
    runtime = AgentRuntime(registry)
    arguments = {"a": 1, "b": 2}
    planner = ScriptedPlanner([ToolCall("mutate", arguments), FinalAnswer("done")])

    result = runtime.run("task", planner)
    arguments["a"] = 999

    assert result.observations[0].arguments == {"a": 1, "b": 2}
    assert seen == {"a": 1, "b": 2}


def test_arguments_mismatch_is_recorded_as_tool_failure_without_retry():
    runtime = AgentRuntime(
        make_registry(),
        retry_policy=RetryPolicy(max_attempts=3),
        sleep=lambda delay: pytest.fail("sleep must not be called"),
    )
    planner = ScriptedPlanner([ToolCall("add", {"a": 1}), FinalAnswer("done")])

    result = runtime.run("task", planner)

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.output is None
    assert observation.attempts == 1
    assert observation.error.startswith("TypeError: ")


def test_unknown_tool_records_failure_and_continues_loop():
    runtime = AgentRuntime(make_registry())
    planner = ScriptedPlanner([ToolCall("missing", {"x": 1}), FinalAnswer("recovered")])

    result = runtime.run("task", planner)

    observation = result.observations[0]
    assert observation.tool_name == "missing"
    assert observation.arguments == {"x": 1}
    assert observation.ok is False
    assert observation.output is None
    assert observation.attempts == 0
    assert observation.error.startswith("ToolNotFoundError: ")
    assert "missing" in observation.error
    assert result.answer == "recovered"
    assert result.steps == 1


@pytest.mark.parametrize(
    "decision",
    [None, "FinalAnswer", 0, {"answer": "done"}, []],
)
def test_invalid_planner_decision_raises_invalid_decision_error(decision):
    runtime = AgentRuntime(make_registry())
    planner = ScriptedPlanner([decision])

    with pytest.raises(InvalidDecisionError):
        runtime.run("task", planner)


def test_step_limit_stops_before_executing_extra_tool_call():
    executed = []

    def count():
        executed.append(1)
        return len(executed)

    registry = ToolRegistry()
    registry.register("count", "Count calls", count)
    runtime = AgentRuntime(registry, max_steps=2)
    planner = ScriptedPlanner([ToolCall("count"), ToolCall("count"), ToolCall("count")])

    with pytest.raises(StepLimitExceeded):
        runtime.run("task", planner)

    assert len(executed) == 2
    assert len(planner.states) == 3


def test_final_answer_is_allowed_after_reaching_step_limit():
    runtime = AgentRuntime(make_registry(), max_steps=1)
    planner = ScriptedPlanner(
        [ToolCall("add", {"a": 1, "b": 1}), FinalAnswer("done")],
    )

    result = runtime.run("task", planner)

    assert result.answer == "done"
    assert result.steps == 1
    assert len(result.observations) == 1


def test_transient_error_is_retried_with_exponential_backoff():
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) < 3:
            raise TransientToolError("busy")
        return "ok"

    registry = ToolRegistry()
    registry.register("flaky", "Flaky tool", flaky)
    sleeps = []
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3, base_delay=0.5),
        sleep=sleeps.append,
    )
    planner = ScriptedPlanner([ToolCall("flaky"), FinalAnswer("done")])

    result = runtime.run("task", planner)

    assert result.observations == (
        Observation(
            tool_name="flaky",
            arguments={},
            ok=True,
            output="ok",
            attempts=3,
        ),
    )
    assert sleeps == [0.5, 1.0]
    assert len(calls) == 3


def test_transient_error_exhausting_attempts_records_failure():
    def always_busy():
        raise TransientToolError("still busy")

    registry = ToolRegistry()
    registry.register("busy", "Always busy", always_busy)
    sleeps = []
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3, base_delay=2.0),
        sleep=sleeps.append,
    )
    planner = ScriptedPlanner([ToolCall("busy"), FinalAnswer("done")])

    result = runtime.run("task", planner)

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.output is None
    assert observation.error == "TransientToolError: still busy"
    assert observation.attempts == 3
    assert sleeps == [2.0, 4.0]
    assert result.answer == "done"


def test_zero_base_delay_does_not_call_sleep():
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) < 3:
            raise TransientToolError("busy")
        return "ok"

    registry = ToolRegistry()
    registry.register("flaky", "Flaky tool", flaky)
    sleeps = []
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3),
        sleep=sleeps.append,
    )

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("flaky"), FinalAnswer("done")]),
    )

    assert result.observations[0].ok is True
    assert result.observations[0].attempts == 3
    assert sleeps == []


def test_single_attempt_policy_does_not_retry_or_sleep():
    calls = []

    def flaky():
        calls.append(1)
        raise TransientToolError("boom")

    registry = ToolRegistry()
    registry.register("flaky", "Flaky tool", flaky)
    sleeps = []
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=1, base_delay=5.0),
        sleep=sleeps.append,
    )

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("flaky"), FinalAnswer("done")]),
    )

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.error == "TransientToolError: boom"
    assert observation.attempts == 1
    assert sleeps == []
    assert calls == [1]


def test_non_transient_error_is_not_retried():
    calls = []

    def broken():
        calls.append(1)
        raise ValueError("bad value")

    registry = ToolRegistry()
    registry.register("broken", "Broken tool", broken)
    sleeps = []
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3, base_delay=1.0),
        sleep=sleeps.append,
    )

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("broken"), FinalAnswer("done")]),
    )

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.error == "ValueError: bad value"
    assert observation.attempts == 1
    assert calls == [1]
    assert sleeps == []


def test_plain_tool_error_is_not_retried():
    calls = []

    def failed():
        calls.append(1)
        raise ToolError("plain failure")

    registry = ToolRegistry()
    registry.register("failed", "Failed tool", failed)
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3, base_delay=1.0),
        sleep=lambda delay: pytest.fail("sleep must not be called"),
    )

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("failed"), FinalAnswer("done")]),
    )

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.error == "ToolError: plain failure"
    assert observation.attempts == 1
    assert calls == [1]


def test_error_without_message_uses_exception_type_only():
    def silent():
        raise SilentError()

    registry = ToolRegistry()
    registry.register("silent", "Silent tool", silent)
    runtime = AgentRuntime(registry)

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("silent"), FinalAnswer("done")]),
    )

    observation = result.observations[0]
    assert observation.ok is False
    assert observation.error == "SilentError"
    assert observation.attempts == 1


def test_base_exception_is_not_caught():
    def interrupt():
        raise KeyboardInterrupt

    registry = ToolRegistry()
    registry.register("interrupt", "Interrupt", interrupt)
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=3, base_delay=1.0),
        sleep=lambda delay: pytest.fail("sleep must not be called"),
    )

    with pytest.raises(KeyboardInterrupt):
        runtime.run(
            "task",
            ScriptedPlanner([ToolCall("interrupt"), FinalAnswer("done")]),
        )


def test_default_sleep_uses_time_sleep(monkeypatch):
    sleeps = []
    monkeypatch.setattr("mini_agent.runtime.time.sleep", sleeps.append)
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) == 1:
            raise TransientToolError("retry me")
        return "ok"

    registry = ToolRegistry()
    registry.register("flaky", "Flaky tool", flaky)
    runtime = AgentRuntime(
        registry,
        retry_policy=RetryPolicy(max_attempts=2, base_delay=1.5),
    )

    result = runtime.run(
        "task",
        ScriptedPlanner([ToolCall("flaky"), FinalAnswer("done")]),
    )

    assert result.observations[0].ok is True
    assert sleeps == [1.5]


def test_observations_are_kept_in_execution_order():
    registry = make_registry()

    def fail():
        raise ValueError("nope")

    registry.register("fail", "Fail", fail)
    runtime = AgentRuntime(registry)
    planner = ScriptedPlanner(
        [
            ToolCall("add", {"a": 1, "b": 2}),
            ToolCall("missing"),
            ToolCall("fail"),
            ToolCall("add", {"a": 10, "b": 20}),
            FinalAnswer("done"),
        ],
    )

    result = runtime.run("task", planner)

    assert [obs.tool_name for obs in result.observations] == [
        "add",
        "missing",
        "fail",
        "add",
    ]
    assert [obs.ok for obs in result.observations] == [True, False, False, True]
    assert [obs.output for obs in result.observations] == [3, None, None, 30]
    assert result.steps == 4


@pytest.mark.parametrize("registry", [None, object(), "registry", [make_registry()]])
def test_constructor_requires_tool_registry(registry):
    with pytest.raises(TypeError):
        AgentRuntime(registry)


@pytest.mark.parametrize("max_steps", [0, -1, True, False, 1.0, "2", None])
def test_constructor_rejects_invalid_max_steps(max_steps):
    with pytest.raises(ValueError):
        AgentRuntime(make_registry(), max_steps=max_steps)


@pytest.mark.parametrize(
    "policy",
    [object(), {"max_attempts": 2}, 1, "policy"],
)
def test_constructor_rejects_invalid_retry_policy(policy):
    with pytest.raises(TypeError):
        AgentRuntime(make_registry(), retry_policy=policy)


@pytest.mark.parametrize("sleep", ["sleep", 0, False, [], object()])
def test_constructor_rejects_non_callable_sleep(sleep):
    with pytest.raises(TypeError):
        AgentRuntime(make_registry(), sleep=sleep)


def test_constructor_defaults():
    registry = make_registry()

    runtime = AgentRuntime(registry)

    assert runtime.registry is registry
    assert runtime.max_steps == 8
    assert runtime.retry_policy == RetryPolicy()


@pytest.mark.parametrize("task", ["", "   ", "\t\n", None, 0, 123, ["task"]])
def test_run_rejects_invalid_task(task):
    runtime = AgentRuntime(make_registry())
    planner = ScriptedPlanner([FinalAnswer("done")])

    with pytest.raises(ValueError):
        runtime.run(task, planner)

    assert planner.states == []


@pytest.mark.parametrize("decide", [None, "decide", 42, object()])
def test_run_rejects_non_callable_planner(decide):
    runtime = AgentRuntime(make_registry())

    with pytest.raises(TypeError):
        runtime.run("task", decide)
