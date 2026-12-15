"""Unit tests for the data objects exchanged with a planner."""
from dataclasses import FrozenInstanceError

import pytest

from mini_agent import (
    AgentResult,
    AgentState,
    FinalAnswer,
    Observation,
    ToolCall,
    ToolSpec,
)


def test_tool_call_defaults_to_empty_arguments():
    call = ToolCall("echo")

    assert call.name == "echo"
    assert call.arguments == {}


def test_tool_call_instances_do_not_share_default_arguments():
    first = ToolCall("echo")
    second = ToolCall("echo")

    first.arguments["value"] = 1

    assert first.arguments == {"value": 1}
    assert second.arguments == {}


def test_final_answer_exposes_text():
    answer = FinalAnswer("done")

    assert answer.text == "done"


def test_observation_defaults_and_fields():
    success = Observation(
        tool_name="echo",
        arguments={"x": 1},
        ok=True,
        output="hi",
        attempts=1,
    )
    assert success.output == "hi"
    assert success.error is None
    assert success.attempts == 1

    failure = Observation(tool_name="echo", arguments={}, ok=False)
    assert failure.output is None
    assert failure.error is None
    assert failure.attempts == 0


def test_agent_state_is_frozen_and_exposes_fields():
    spec = ToolSpec(name="echo", description="Echo", handler=lambda: None)
    observation = Observation(tool_name="echo", arguments={}, ok=True)
    state = AgentState(task="task", tools=(spec,), observations=(observation,))

    assert state.task == "task"
    assert state.tools == (spec,)
    assert state.observations == (observation,)
    with pytest.raises(FrozenInstanceError):
        state.task = "other"


def test_agent_result_exposes_fields():
    observation = Observation(
        tool_name="echo",
        arguments={},
        ok=True,
        output="hi",
        attempts=1,
    )

    result = AgentResult(answer="done", observations=(observation,), steps=1)

    assert result.answer == "done"
    assert result.observations == (observation,)
    assert result.steps == 1
