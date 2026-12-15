"""Unit tests for ToolRegistry validation, lookup and ordering."""
import pytest

from mini_agent import (
    ToolError,
    ToolNotFoundError,
    ToolRegistrationError,
    ToolRegistry,
    ToolSpec,
)


def handler():
    return "ok"


@pytest.mark.parametrize("name", ["a", "a1", "a1_b2", "tool_name_9"])
def test_register_accepts_valid_names(name):
    registry = ToolRegistry()

    spec = registry.register(name, "description", handler)

    assert spec == ToolSpec(name=name, description="description", handler=handler)
    assert registry.get(name) is spec
    assert len(registry) == 1


@pytest.mark.parametrize(
    "name",
    [
        "",
        "A",
        "1tool",
        "with-dash",
        "with space",
        "_private",
        "tool!",
        "工具",
        None,
        123,
        b"tool",
    ],
)
def test_register_rejects_invalid_names(name):
    registry = ToolRegistry()

    with pytest.raises(ToolRegistrationError):
        registry.register(name, "description", handler)

    assert len(registry) == 0
    assert name not in registry


@pytest.mark.parametrize("description", ["", " ", "\t\n", None, 123])
def test_register_rejects_invalid_descriptions(description):
    registry = ToolRegistry()

    with pytest.raises(ToolRegistrationError):
        registry.register("tool", description, handler)

    assert len(registry) == 0


@pytest.mark.parametrize("bad_handler", [None, "handler", 123, object()])
def test_register_rejects_non_callable_handlers(bad_handler):
    registry = ToolRegistry()

    with pytest.raises(ToolRegistrationError):
        registry.register("tool", "description", bad_handler)

    assert len(registry) == 0


def test_register_trims_description_and_preserves_handler():
    registry = ToolRegistry()

    spec = registry.register("echo", "  Echo text \n", handler)

    assert spec.description == "Echo text"
    assert spec.handler is handler
    assert registry.get("echo").description == "Echo text"


def test_names_and_specs_preserve_registration_order():
    registry = ToolRegistry()

    def other():
        return "other"

    first = registry.register("second_tool", "  B  ", handler)
    second = registry.register("first_tool", "A", other)

    assert registry.names() == ("second_tool", "first_tool")
    assert registry.specs() == (first, second)
    assert [spec.description for spec in registry.specs()] == ["B", "A"]


def test_duplicate_registration_raises_without_overwriting_original():
    registry = ToolRegistry()
    original = registry.register("echo", "original", handler)

    def replacement():
        return "replacement"

    with pytest.raises(ToolRegistrationError):
        registry.register("echo", "replacement", replacement)

    assert registry.get("echo") is original
    assert registry.names() == ("echo",)
    assert len(registry) == 1


def test_get_unknown_name_raises_tool_not_found_error_with_name():
    registry = ToolRegistry()

    with pytest.raises(ToolNotFoundError) as excinfo:
        registry.get("missing")

    assert isinstance(excinfo.value, ToolError)
    assert "missing" in str(excinfo.value)


@pytest.mark.parametrize("name", [None, 123, ["tool"]])
def test_get_non_string_name_raises_tool_not_found_error_with_name(name):
    registry = ToolRegistry()

    with pytest.raises(ToolNotFoundError) as excinfo:
        registry.get(name)

    assert str(name) in str(excinfo.value)


def test_len_and_contains_track_registered_tools():
    registry = ToolRegistry()
    assert len(registry) == 0
    assert "echo" not in registry

    registry.register("echo", "echo", handler)

    assert len(registry) == 1
    assert "echo" in registry
    assert "missing" not in registry
    assert 123 not in registry
    assert None not in registry
