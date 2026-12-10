"""Tests for the settings loader.

Every test builds Settings with `_env_file=None` and controlled environment
variables, so the developer's real `.env` is never read.
"""

from pathlib import Path

import pytest
from pydantic import ValidationError

from green_bull.settings import Settings

ENV_NAMES = [
    "ALPACA_API_KEY",
    "ALPACA_SECRET_KEY",
    "ALPACA_PAPER",
    "FRED_API_KEY",
    "FINNHUB_API_KEY",
    "ANTHROPIC_API_KEY",
    "IBKR_HOST",
    "IBKR_PORT",
    "IBKR_CLIENT_ID",
    "DATABASE_PATH",
]


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    """Remove every setting from the environment, so the shell can't leak in."""
    for name in ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


def make_settings() -> Settings:
    return Settings(_env_file=None)


def test_values_load_from_environment(monkeypatch):
    monkeypatch.setenv("ALPACA_API_KEY", "fake-key-for-tests")
    monkeypatch.setenv("IBKR_PORT", "4002")

    settings = make_settings()

    assert settings.alpaca_api_key.get_secret_value() == "fake-key-for-tests"
    assert settings.ibkr_port == 4002


def test_secrets_never_appear_in_repr_or_str(monkeypatch):
    monkeypatch.setenv("ALPACA_SECRET_KEY", "fake-secret-for-tests")

    settings = make_settings()

    assert "fake-secret-for-tests" not in repr(settings)
    assert "fake-secret-for-tests" not in str(settings)


def test_loads_with_defaults_when_nothing_is_set():
    settings = make_settings()

    assert settings.alpaca_api_key.get_secret_value() == ""
    assert settings.alpaca_paper is True
    assert settings.ibkr_host == "127.0.0.1"
    assert settings.ibkr_port == 7497
    assert settings.ibkr_client_id == 1


def test_empty_value_loads_as_empty_secret(monkeypatch):
    # `.env.example` ships lines like `FRED_API_KEY=`: set, but empty.
    monkeypatch.setenv("FRED_API_KEY", "")

    settings = make_settings()

    assert settings.fred_api_key.get_secret_value() == ""


def test_alpaca_live_trading_is_rejected(monkeypatch):
    monkeypatch.setenv("ALPACA_PAPER", "false")

    with pytest.raises(ValidationError):
        make_settings()


@pytest.mark.parametrize("live_port", ["7496", "4001"])
def test_ibkr_live_ports_are_rejected(monkeypatch, live_port):
    monkeypatch.setenv("IBKR_PORT", live_port)

    with pytest.raises(ValidationError):
        make_settings()


@pytest.mark.parametrize("paper_port", ["7497", "4002"])
def test_ibkr_paper_ports_are_accepted(monkeypatch, paper_port):
    monkeypatch.setenv("IBKR_PORT", paper_port)

    assert make_settings().ibkr_port == int(paper_port)


# ---------------------------------------------------------------- database path

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_database_defaults_to_the_git_ignored_data_folder():
    assert make_settings().database_path == REPO_ROOT / "data" / "green_bull.duckdb"


def test_empty_database_path_falls_back_to_the_default(monkeypatch):
    # `.env.example` ships `DATABASE_PATH=` (set, but empty).
    monkeypatch.setenv("DATABASE_PATH", "")

    assert make_settings().database_path == REPO_ROOT / "data" / "green_bull.duckdb"


def test_relative_database_path_resolves_against_the_repo_root(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", "data/other.duckdb")
    monkeypatch.chdir(tmp_path)  # the working folder must not matter

    assert make_settings().database_path == REPO_ROOT / "data" / "other.duckdb"


def test_absolute_database_path_is_kept(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "bars.duckdb"))

    assert make_settings().database_path == tmp_path / "bars.duckdb"
