"""Storage for daily bars: one local DuckDB file (ADR 0003).

This is the only module that contains SQL. Every value is passed as a bound `?`
parameter, never pasted into the SQL text, so a symbol can't change a query.

Raw and adjusted bars live in the same table; `adjustment` is part of the key.
Writes are upserts, so storing the same bars again changes nothing, and
storing a restated bar (after a dividend or split) overwrites the old values.

DuckDB allows one read-write *process* per file at a time. Threads inside that
process can share it. Keep this in mind once the API and a scheduler exist.
"""

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Self, get_args

import duckdb

from green_bull.market_data import Adjustment, DailyBar

# Where the bars came from. One value for now; see ADR 0003 for multi-source plans.
DEFAULT_SOURCE = "alpaca-sip"

_ADJUSTMENTS = set(get_args(Adjustment))  # {"raw", "split", "all"}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS daily_bars (
    symbol      VARCHAR     NOT NULL,
    date        DATE        NOT NULL,          -- New York trading day
    adjustment  VARCHAR     NOT NULL CHECK (adjustment IN ('raw', 'split', 'all')),
    open        DOUBLE      NOT NULL,
    high        DOUBLE      NOT NULL,
    low         DOUBLE      NOT NULL,
    close       DOUBLE      NOT NULL,
    volume      DOUBLE      NOT NULL,          -- adjusted volume can be fractional
    vwap        DOUBLE,
    source      VARCHAR     NOT NULL,
    fetched_at  TIMESTAMPTZ NOT NULL,          -- when this row was last written
    PRIMARY KEY (symbol, date, adjustment)
)
"""

# Bulk upsert. Each `?` is a whole column passed as one list; `unnest` turns the
# lists back into rows. One statement for the whole batch is about 200x faster
# in DuckDB than `executemany`, which runs the statement once per row.
_UPSERT = """
INSERT INTO daily_bars
SELECT
    unnest(?::VARCHAR[]), unnest(?::DATE[]), ?, unnest(?::DOUBLE[]),
    unnest(?::DOUBLE[]), unnest(?::DOUBLE[]), unnest(?::DOUBLE[]),
    unnest(?::DOUBLE[]), unnest(?::DOUBLE[]), ?, ?
ON CONFLICT (symbol, date, adjustment) DO UPDATE SET
    open = EXCLUDED.open,
    high = EXCLUDED.high,
    low = EXCLUDED.low,
    close = EXCLUDED.close,
    volume = EXCLUDED.volume,
    vwap = EXCLUDED.vwap,
    source = EXCLUDED.source,
    fetched_at = EXCLUDED.fetched_at
"""


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _check_adjustment(adjustment: str) -> None:
    if adjustment not in _ADJUSTMENTS:
        raise ValueError(f"adjustment must be one of {sorted(_ADJUSTMENTS)}, got {adjustment!r}")


@dataclass(frozen=True, slots=True)
class StoredRange:
    """How much history is stored for one symbol and adjustment."""

    symbol: str
    adjustment: str
    rows: int
    first: date
    last: date


class DailyBarStore:
    """Daily bars in a DuckDB file. Use as a context manager so the file is closed."""

    def __init__(self, path: Path | str, now: Callable[[], datetime] = _utc_now,
                 read_only: bool = False) -> None:
        """Open the file. `read_only=True` (used by the API) never creates or changes anything:
        a missing file raises `duckdb.Error`, and so does `upsert`."""
        path = Path(path)
        if not read_only:
            path.parent.mkdir(parents=True, exist_ok=True)
        self._con = duckdb.connect(str(path), read_only=read_only)
        if not read_only:
            self._con.execute(_SCHEMA)
        self._now = now  # injectable so tests control fetched_at

    def close(self) -> None:
        self._con.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc_info) -> None:
        self.close()

    # -------- write

    def upsert(self, bars: Iterable[DailyBar], adjustment: Adjustment,
               source: str = DEFAULT_SOURCE) -> int:
        """Insert or overwrite bars. Returns the number of rows written."""
        _check_adjustment(adjustment)
        # DuckDB doesn't promise which row wins when one INSERT holds the same
        # key twice, so remove duplicates here: the last one wins.
        unique = list({(b.symbol, b.date): b for b in bars}.values())
        if not unique:
            return 0

        columns = [
            [b.symbol for b in unique],
            [b.date for b in unique],
            adjustment,
            [b.open for b in unique],
            [b.high for b in unique],
            [b.low for b in unique],
            [b.close for b in unique],
            [b.volume for b in unique],
            [b.vwap for b in unique],
            source,
            self._now(),
        ]
        # A single statement is already atomic in DuckDB: all rows or none.
        self._con.execute(_UPSERT, columns)
        return len(unique)

    # -------- read

    def read(self, symbol: str, start: date | None = None, end: date | None = None,
             adjustment: Adjustment = "all") -> list[DailyBar]:
        """Bars for one symbol, oldest first; `start` and `end` are inclusive."""
        _check_adjustment(adjustment)
        rows = self._con.execute(
            """
            SELECT symbol, date, open, high, low, close, volume, vwap
            FROM daily_bars
            WHERE symbol = ? AND adjustment = ?
              AND (?::DATE IS NULL OR date >= ?::DATE)
              AND (?::DATE IS NULL OR date <= ?::DATE)
            ORDER BY date
            """,
            [symbol, adjustment, start, start, end, end],
        ).fetchall()
        return [DailyBar(*row) for row in rows]

    def latest_dates(self, adjustment: Adjustment) -> dict[str, date]:
        """Newest stored day per symbol. Symbols with no rows are absent."""
        return self._dates("max", adjustment)

    def earliest_dates(self, adjustment: Adjustment) -> dict[str, date]:
        """Oldest stored day per symbol. Symbols with no rows are absent."""
        return self._dates("min", adjustment)

    def _dates(self, func: str, adjustment: Adjustment) -> dict[str, date]:
        _check_adjustment(adjustment)
        assert func in ("min", "max")  # chosen by our code, never by input
        rows = self._con.execute(
            f"SELECT symbol, {func}(date) FROM daily_bars WHERE adjustment = ? GROUP BY symbol",
            [adjustment],
        ).fetchall()
        return dict(rows)

    def fetched_at(self, symbol: str, day: date, adjustment: Adjustment) -> datetime | None:
        """When one row was last written (shows when a restatement happened)."""
        row = self._con.execute(
            "SELECT fetched_at FROM daily_bars WHERE symbol = ? AND date = ? AND adjustment = ?",
            [symbol, day, adjustment],
        ).fetchone()
        return row[0] if row else None

    def summary(self) -> list[StoredRange]:
        """Row count and first/last day per symbol and adjustment."""
        rows = self._con.execute(
            """
            SELECT symbol, adjustment, count(*), min(date), max(date)
            FROM daily_bars
            GROUP BY symbol, adjustment
            ORDER BY symbol, adjustment
            """
        ).fetchall()
        return [StoredRange(*row) for row in rows]
