"""Tests for the Alpaca key check.

Settings are built with `_env_file=None` and a cleaned environment, so the
developer's real `.env` is never read and no network is used.
"""

import pytest

from green_bull.credentials import MissingSettingError, require_alpaca_keys
from green_bull.settings import Settings


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("ALPACA_API_KEY", "ALPACA_SECRET_KEY"):
        monkeypatch.delenv(name, raising=False)


def make(key: str = "", secret: str = "") -> Settings:
    return Settings(_env_file=None, alpaca_api_key=key, alpaca_secret_key=secret)


def test_both_present_returns_plain_strings():
    assert require_alpaca_keys(make("k", "s")) == ("k", "s")


def test_missing_key_is_named():
    with pytest.raises(MissingSettingError) as err:
        require_alpaca_keys(make(secret="s"))
    assert "ALPACA_API_KEY" in str(err.value)
    assert "ALPACA_SECRET_KEY" not in str(err.value)


def test_missing_secret_is_named():
    with pytest.raises(MissingSettingError) as err:
        require_alpaca_keys(make(key="k"))
    assert "ALPACA_SECRET_KEY" in str(err.value)
    assert "ALPACA_API_KEY" not in str(err.value)


def test_both_missing_names_both():
    with pytest.raises(MissingSettingError) as err:
        require_alpaca_keys(make())
    assert "ALPACA_API_KEY" in str(err.value)
    assert "ALPACA_SECRET_KEY" in str(err.value)


def test_whitespace_only_counts_as_missing():
    with pytest.raises(MissingSettingError):
        require_alpaca_keys(make("   ", "s"))


def test_error_never_contains_the_values():
    with pytest.raises(MissingSettingError) as err:
        require_alpaca_keys(make(key="SECRET-VALUE-123"))
    assert "SECRET-VALUE-123" not in str(err.value)
