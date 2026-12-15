"""Unit tests for the exception hierarchy."""
import pytest

from mini_agent import (
    AgentError,
    InvalidDecisionError,
    StepLimitExceeded,
    ToolError,
    ToolNotFoundError,
    ToolRegistrationError,
    TransientToolError,
)


@pytest.mark.parametrize(
    "error_type",
    [AgentError, ToolError, ToolRegistrationError, ToolNotFoundError, TransientToolError, StepLimitExceeded],
)
def test_agent_errors_derive_from_exception(error_type):
    assert issubclass(error_type, Exception)
    assert issubclass(error_type, AgentError) or error_type is AgentError


@pytest.mark.parametrize(
    "error_type",
    [ToolError, ToolRegistrationError, ToolNotFoundError, TransientToolError],
)
def test_tool_errors_derive_from_tool_error(error_type):
    assert issubclass(error_type, ToolError)


def test_invalid_decision_error_is_agent_and_type_error():
    assert issubclass(InvalidDecisionError, AgentError)
    assert issubclass(InvalidDecisionError, TypeError)

    error = InvalidDecisionError("bad decision")

    assert isinstance(error, TypeError)
    assert "bad decision" in str(error)


def test_step_limit_exceeded_is_agent_error():
    assert issubclass(StepLimitExceeded, AgentError)
