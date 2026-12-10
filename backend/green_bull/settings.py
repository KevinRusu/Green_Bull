"""The one place that reads configuration (environment variables and `.env`).

Other code does `from green_bull.settings import Settings` and never touches
`os.environ` or opens `.env` itself.
"""

from pathlib import Path

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Paths are found relative to this file (not the working directory), so they
# work no matter where the program is started from.
REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = REPO_ROOT / ".env"

# data/ is git-ignored: market data must never be committed (ARCHITECTURE.md section 10).
DEFAULT_DATABASE_PATH = REPO_ROOT / "data" / "green_bull.duckdb"

# IBKR paper-trading ports: 7497 (TWS) and 4002 (IB Gateway). The live ports
# (7496, 4001) are deliberately not allowed (CLAUDE.md hard rule).
IBKR_PAPER_PORTS = {7497, 4002}


class Settings(BaseSettings):
    """Typed settings; field names match the variables in `.env.example`."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",  # ignore variables we don't know about
    )

    # Keys are optional at load time and default to empty. Each consumer checks
    # the keys it needs and reports exactly which one is missing.
    # SecretStr prints as '**********', so keys can't leak through logs or repr.
    alpaca_api_key: SecretStr = SecretStr("")
    alpaca_secret_key: SecretStr = SecretStr("")
    alpaca_paper: bool = True
    fred_api_key: SecretStr = SecretStr("")
    finnhub_api_key: SecretStr = SecretStr("")
    anthropic_api_key: SecretStr = SecretStr("")

    ibkr_host: str = "127.0.0.1"
    ibkr_port: int = 7497
    ibkr_client_id: int = 1

    # Local DuckDB file for stored market data (ADR 0003).
    database_path: Path = DEFAULT_DATABASE_PATH

    @field_validator("database_path", mode="before")
    @classmethod
    def empty_database_path_means_default(cls, value: object) -> object:
        # `.env.example` ships `DATABASE_PATH=`; empty must not become Path("").
        if value is None or (isinstance(value, str) and not value.strip()):
            return DEFAULT_DATABASE_PATH
        return value

    @field_validator("database_path")
    @classmethod
    def resolve_against_repo_root(cls, value: Path) -> Path:
        # A relative path means "relative to the repo", never to the working folder.
        return value if value.is_absolute() else REPO_ROOT / value

    @field_validator("alpaca_paper")
    @classmethod
    def alpaca_must_be_paper(cls, value: bool) -> bool:
        if not value:
            raise ValueError("ALPACA_PAPER must be true: only paper trading is allowed")
        return value

    @field_validator("ibkr_port")
    @classmethod
    def ibkr_must_use_paper_port(cls, value: int) -> int:
        if value not in IBKR_PAPER_PORTS:
            raise ValueError(
                f"IBKR_PORT must be a paper port {sorted(IBKR_PAPER_PORTS)}, got {value}"
            )
        return value
