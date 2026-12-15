"""Exception hierarchy for the mini agent core."""


class AgentError(Exception):
    """Base class for errors raised by the agent core."""


class ToolError(AgentError):
    """Base class for tool-related errors."""


class ToolRegistrationError(ToolError):
    """A tool definition is invalid or conflicts with an existing name."""


class ToolNotFoundError(ToolError):
    """A requested tool name is not registered."""


class TransientToolError(ToolError):
    """A tool failed in a way that may succeed on another attempt."""


class InvalidDecisionError(AgentError, TypeError):
    """The planner returned something other than a ToolCall or FinalAnswer."""


class StepLimitExceeded(AgentError):
    """The planner asked for another tool call after the configured step budget."""
