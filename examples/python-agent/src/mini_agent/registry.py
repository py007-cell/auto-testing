"""Tool registration and lookup."""
from __future__ import annotations

import re

from .errors import ToolNotFoundError, ToolRegistrationError
from .models import ToolHandler, ToolSpec

TOOL_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*$")


class ToolRegistry:
    """A small, order-preserving registry of callable tools."""

    def __init__(self) -> None:
        self._tools: dict[str, ToolSpec] = {}

    def register(self, name: str, description: str, handler: ToolHandler) -> ToolSpec:
        """Validate and add a tool, returning the stored specification."""
        if not isinstance(name, str) or TOOL_NAME_RE.fullmatch(name) is None:
            raise ToolRegistrationError(f"Invalid tool name: {name!r}")
        if not isinstance(description, str) or not description.strip():
            raise ToolRegistrationError("Tool description must be a non-empty string")
        if not callable(handler):
            raise ToolRegistrationError(f"Handler for tool {name!r} must be callable")
        if name in self._tools:
            raise ToolRegistrationError(f"Tool {name!r} is already registered")
        spec = ToolSpec(name=name, description=description.strip(), handler=handler)
        self._tools[name] = spec
        return spec

    def get(self, name: str) -> ToolSpec:
        """Return one tool or raise ToolNotFoundError."""
        if not isinstance(name, str):
            raise ToolNotFoundError(f"No tool registered with name {name!r}")
        try:
            return self._tools[name]
        except KeyError:
            raise ToolNotFoundError(f"No tool registered with name {name!r}") from None

    def names(self) -> tuple[str, ...]:
        """Return registered names in registration order."""
        return tuple(self._tools)

    def specs(self) -> tuple[ToolSpec, ...]:
        """Return registered specifications in registration order."""
        return tuple(self._tools.values())

    def __contains__(self, name: object) -> bool:
        return isinstance(name, str) and name in self._tools

    def __len__(self) -> int:
        return len(self._tools)
