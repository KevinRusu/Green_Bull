"""Keep stored daily bars up to date from a market data provider (ADR 0003).

Two series per symbol, with different rules:

- raw ("as traded"): never changes once a session is over, so fetch only from
  the newest stored day minus RAW_OVERLAP (the overlap catches late corrections).
- all (adjusted for splits and dividends): a new dividend or split restates
  *every* earlier price, so re-fetch the whole stored range each run and
  overwrite it. Re-fetching only a recent window would leave old prices wrong.

Requests go one calendar year at a time, with a pause between calls, to stay
well inside Alpaca's 200 historical calls/min (see `PAUSE_SECONDS`).
"""

import time
from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from green_bull.bar_store import DailyBarStore
from green_bull.market_data import Adjustment, MarketDataProvider

RAW_OVERLAP = timedelta(days=7)  # about one trading week

# Pause between our calls. One call is one year x up to 76 symbols, which
# alpaca-py splits into 2 batches (50 symbols each) and pages of 10,000 bars:
# about 3 HTTP requests. 3 requests every 1.5 s or more = at most 120 a minute.
PAUSE_SECONDS = 1.5

ADJUSTMENTS: tuple[Adjustment, ...] = ("raw", "all")


@dataclass(frozen=True, slots=True)
class SyncReport:
    rows_written: dict[str, int]  # per adjustment; re-written rows count too
    no_data: tuple[str, ...]  # requested symbols that have nothing stored afterwards
    calls: int  # provider calls made


def yearly_windows(start: date, end: date) -> list[tuple[date, date]]:
    """Split [start, end] (inclusive) at calendar-year boundaries."""
    windows = []
    while start <= end:
        window_end = min(date(start.year, 12, 31), end)
        windows.append((start, window_end))
        start = date(start.year + 1, 1, 1)
    return windows


def _fetch_starts(store: DailyBarStore, symbols: Sequence[str], start: date,
                  adjustment: Adjustment) -> dict[date, list[str]]:
    """Decide where each symbol's fetch begins, grouped so symbols share calls."""
    earliest = store.earliest_dates(adjustment)
    latest = store.latest_dates(adjustment)
    groups: dict[date, list[str]] = defaultdict(list)
    for symbol in symbols:
        if symbol not in earliest:
            begin = start  # nothing stored: full history
        elif adjustment == "raw" and earliest[symbol] <= start:
            begin = latest[symbol] - RAW_OVERLAP  # incremental, with overlap
        else:
            # Adjusted: always the whole stored range (or further back if asked).
            # Raw asked to start before what's stored: extend history backwards.
            begin = min(start, earliest[symbol])
        groups[begin].append(symbol)
    return groups


def sync_daily_bars(
    provider: MarketDataProvider,
    store: DailyBarStore,
    symbols: Sequence[str],
    start: date,
    end: date,
    *,
    sleep: Callable[[float], None] = time.sleep,
    pause_seconds: float = PAUSE_SECONDS,
) -> SyncReport:
    """Fetch and store raw and adjusted daily bars for `symbols` up to `end`.

    Safe to re-run: the store upserts, so repeated days are overwritten, not
    duplicated. `start` is where history begins for symbols not yet stored.
    """
    if start > end:
        raise ValueError(f"start {start} is after end {end}")

    symbols = list(dict.fromkeys(symbols))  # drop duplicates, keep order
    rows_written = {adjustment: 0 for adjustment in ADJUSTMENTS}
    calls = 0

    for adjustment in ADJUSTMENTS:
        for begin, group in sorted(_fetch_starts(store, symbols, start, adjustment).items()):
            for window_start, window_end in yearly_windows(begin, end):
                if calls:
                    sleep(pause_seconds)  # not before the first call
                result = provider.get_daily_bars(group, window_start, window_end, adjustment)
                calls += 1
                for bars in result.data.values():
                    rows_written[adjustment] += store.upsert(bars, adjustment)

    stored = set(store.latest_dates("raw")) & set(store.latest_dates("all"))
    no_data = tuple(s for s in symbols if s not in stored)
    return SyncReport(rows_written, no_data, calls)
