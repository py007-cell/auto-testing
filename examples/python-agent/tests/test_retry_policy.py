"""Unit tests for RetryPolicy validation."""
import pytest

from mini_agent import RetryPolicy


def test_defaults():
    policy = RetryPolicy()

    assert policy.max_attempts == 1
    assert policy.base_delay == 0.0


@pytest.mark.parametrize("max_attempts", [1, 2, 10])
def test_accepts_positive_integer_max_attempts(max_attempts):
    assert RetryPolicy(max_attempts=max_attempts).max_attempts == max_attempts


@pytest.mark.parametrize(
    "max_attempts",
    [0, -1, True, False, 1.0, 1.5, "2", None],
)
def test_rejects_invalid_max_attempts(max_attempts):
    with pytest.raises(ValueError):
        RetryPolicy(max_attempts=max_attempts)


@pytest.mark.parametrize("base_delay", [0, 0.0, 0.25, 3])
def test_accepts_non_negative_delays(base_delay):
    assert RetryPolicy(base_delay=base_delay).base_delay == base_delay


@pytest.mark.parametrize(
    "base_delay",
    [-0.001, -1, True, False, "0", None],
)
def test_rejects_invalid_base_delay(base_delay):
    with pytest.raises(ValueError):
        RetryPolicy(base_delay=base_delay)
