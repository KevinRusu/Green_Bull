"""The starting watchlist: typed models plus a loader for `watchlist.yaml`.

The YAML file is only the *starting data*. Later the watchlist lives in the
database and the UI edits it (ARCHITECTURE.md section 3). These models are
what both the file and the database will be validated against.
"""

from pathlib import Path
from typing import Annotated

import yaml
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

DEFAULT_WATCHLIST_PATH = Path(__file__).resolve().parent / "watchlist.yaml"

# Upper-case letters, 1-5 of them, optionally a share class: AAPL, BRK.B.
Symbol = Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,5}(\.[A-Z])?$")]


class _Strict(BaseModel):
    """Base class: unknown fields are errors, so a typo can't silently drop data."""

    model_config = ConfigDict(extra="forbid")


class IndexEtf(_Strict):
    """A major index, priced live through an ETF proxy (SPY for the S&P 500)."""

    name: str
    etf: Symbol


class EndOfDayIndex(_Strict):
    """An index with end-of-day data only (VIX). Not a symbol we fetch from Alpaca."""

    name: str
    symbol: str


class Sector(_Strict):
    """A GICS sector: its SPDR ETF plus the largest names by weight."""

    name: str
    etf: Symbol
    stocks: list[Symbol] = Field(min_length=1)


class GlobalEtf(_Strict):
    """A US-listed ETF for the global context panel."""

    name: str
    symbol: Symbol


class Watchlist(_Strict):
    indices: list[IndexEtf]
    end_of_day_indices: list[EndOfDayIndex]
    sectors: list[Sector]
    global_etfs: list[GlobalEtf]

    def tradable_symbols(self) -> list[str]:
        """Every symbol we fetch prices for, in file order. Excludes end-of-day indices."""
        symbols = [index.etf for index in self.indices]
        for sector in self.sectors:
            symbols.append(sector.etf)
            symbols.extend(sector.stocks)
        symbols.extend(etf.symbol for etf in self.global_etfs)
        return symbols

    @model_validator(mode="after")
    def symbols_are_unique(self) -> "Watchlist":
        # Includes end-of-day symbols, so VIX can't also appear as a tradable one.
        everything = self.tradable_symbols() + [i.symbol for i in self.end_of_day_indices]
        seen: set[str] = set()
        duplicates = sorted({s for s in everything if s in seen or seen.add(s)})
        if duplicates:
            raise ValueError(f"duplicate symbols in watchlist: {', '.join(duplicates)}")
        return self


def load_watchlist(path: Path = DEFAULT_WATCHLIST_PATH) -> Watchlist:
    """Read and validate a watchlist YAML file. Raises ValidationError if it is wrong."""
    with open(path, encoding="utf-8") as file:
        return Watchlist.model_validate(yaml.safe_load(file))
