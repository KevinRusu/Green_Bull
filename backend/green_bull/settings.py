"""The one place that reads configuration (environment variables and `.env`).

Other code does `from green_bull.settings import Settings` and never touches
`os.environ` or opens `.env` itself.
"""

from pathlib import Path

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Repo-root `.env`, found relative to this file (not the working directory),
# so it works no matter where the program is started from.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"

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
