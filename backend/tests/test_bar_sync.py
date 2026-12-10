"""Tests for syncing daily bars from a provider into the store.

A fake provider serves bars from an in-memory "market" and records every call.
Nothing sleeps: the pause between calls is injected.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

import pytest

from green_bull.bar_store import DailyBarStore
from green_bull.bar_sync import RAW_OVERLAP, sync_daily_bars, yearly_windows
from green_bull.market_data import Adjustment, DailyBar, DailyBarsResult


def bar(symbol: str, day: date, close: float) -> DailyBar:
    return DailyBar(symbol=symbol, date=day, open=close, high=close, low=close,
                    close=close, volume=100.0, vwap=None)


def weekdays(start: date, end: date) -> list[date]:
    days, d = [], start
    while d <= end:
        if d.weekday() < 5:
            days.append(d)
        d += timedelta(days=1)
    return days


@dataclass(frozen=True)
class Call:
    symbols: tuple[str, ...]
    start: date
    end: date
    adjustment: Adjustment


class FakeProvider:
    """Serves `market[adjustment][symbol]` filtered by date; records each call."""

    def __init__(self, market: dict[str, dict[str, list[DailyBar]]]) -> None:
        self.market = market
        self.calls: list[Call] = []

    def get_snapshots(self, symbols):  # part of the Protocol; unused here
        raise NotImplementedError

    def get_daily_bars(self, symbols: Sequence[str], start: date, end: date | None = None,
                       adjustment: Adjustment = "all") -> DailyBarsResult:
        assert end is not None, "sync must always pass an explicit end"
        self.calls.append(Call(tuple(symbols), start, end, adjustment))
        data = {}
        for s in symbols:
            bars = [b for b in self.market.get(adjustment, {}).get(s, []) if start <= b.date <= end]
            if bars:
                data[s] = bars
        return DailyBarsResult(data, tuple(s for s in symbols if s not in data))


def flat_market(symbols, start, end, raw=100.0, adj=90.0):
    days = weekdays(start, end)
    return {
        "raw": {s: [bar(s, d, raw) for d in days] for s in symbols},
        "all": {s: [bar(s, d, adj) for d in days] for s in symbols},
    }


@pytest.fixture
def store(tmp_path):
    with DailyBarStore(tmp_path / "bars.duckdb") as s:
        yield s


class Sleeper:
    def __init__(self) -> None:
        self.pauses: list[float] = []

    def __call__(self, seconds: float) -> None:
        self.pauses.append(seconds)


# ---------------------------------------------------------------- windows


def test_yearly_windows_follow_calendar_years():
    assert yearly_windows(date(2016, 3, 1), date(2018, 2, 1)) == [
        (date(2016, 3, 1), date(2016, 12, 31)),
        (date(2017, 1, 1), date(2017, 12, 31)),
        (date(2018, 1, 1), date(2018, 2, 1)),
    ]


def test_yearly_windows_single_day_and_empty():
    assert yearly_windows(date(2026, 5, 5), date(2026, 5, 5)) == [(date(2026, 5, 5), date(2026, 5, 5))]
    assert yearly_windows(date(2026, 5, 6), date(2026, 5, 5)) == []


# ---------------------------------------------------------------- first backfill


def test_first_backfill_stores_raw_and_adjusted(store):
    start, end = date(2025, 11, 3), date(2026, 1, 9)
    provider = FakeProvider(flat_market(["SPY", "QQQ"], start, end))

    report = sync_daily_bars(provider, store, ["SPY", "QQQ"], start=start, end=end, sleep=Sleeper())

    n = len(weekdays(start, end))
    assert len(store.read("SPY", adjustment="raw")) == n
    assert len(store.read("QQQ", adjustment="all")) == n
    assert report.rows_written == {"raw": 2 * n, "all": 2 * n}
    assert report.no_data == ()
    # One call per adjustment per calendar year (2025 and 2026), all symbols together.
    assert len(provider.calls) == 4
    assert {c.symbols for c in provider.calls} == {("SPY", "QQQ")}


def test_symbol_without_any_data_is_reported(store):
    start, end = date(2026, 1, 5), date(2026, 1, 9)
    provider = FakeProvider(flat_market(["SPY"], start, end))

    report = sync_daily_bars(provider, store, ["SPY", "GHOST"], start=start, end=end, sleep=Sleeper())

    assert report.no_data == ("GHOST",)


# ---------------------------------------------------------------- re-runs


def test_rerun_adds_no_duplicates(store):
    start, end = date(2026, 1, 5), date(2026, 1, 30)
    provider = FakeProvider(flat_market(["SPY"], start, end))

    sync_daily_bars(provider, store, ["SPY"], start=start, end=end, sleep=Sleeper())
    sync_daily_bars(provider, store, ["SPY"], start=start, end=end, sleep=Sleeper())

    n = len(weekdays(start, end))
    assert len(store.read("SPY", adjustment="raw")) == n
    assert len(store.read("SPY", adjustment="all")) == n


def test_raw_is_incremental_from_latest_minus_overlap(store):
    start, first_end, second_end = date(2026, 1, 5), date(2026, 1, 30), date(2026, 2, 6)
    provider = FakeProvider(flat_market(["SPY"], start, second_end))
    sync_daily_bars(provider, store, ["SPY"], start=start, end=first_end, sleep=Sleeper())
    provider.calls.clear()

    sync_daily_bars(provider, store, ["SPY"], start=start, end=second_end, sleep=Sleeper())

    [raw_call] = [c for c in provider.calls if c.adjustment == "raw"]
    assert raw_call.start == date(2026, 1, 30) - RAW_OVERLAP  # latest stored minus overlap
    assert raw_call.end == second_end
    assert store.latest_dates("raw") == {"SPY": date(2026, 2, 6)}


def test_adjusted_is_refreshed_over_the_whole_stored_range(store):
    start, end = date(2026, 1, 5), date(2026, 1, 30)
    provider = FakeProvider(flat_market(["SPY"], start, end, adj=90.0))
    sync_daily_bars(provider, store, ["SPY"], start=start, end=end, sleep=Sleeper())

    # A dividend: every adjusted close before the ex-date is restated, back to the start.
    provider.market["all"]["SPY"] = [bar("SPY", b.date, 89.1) for b in provider.market["all"]["SPY"]]
    provider.calls.clear()
    # Even a run asked to start later re-fetches adjusted from the earliest stored day.
    sync_daily_bars(provider, store, ["SPY"], start=date(2026, 1, 26), end=end, sleep=Sleeper())

    [adj_call] = [c for c in provider.calls if c.adjustment == "all"]
    assert adj_call.start == start
    assert {b.close for b in store.read("SPY", adjustment="all")} == {89.1}
    assert {b.close for b in store.read("SPY", adjustment="raw")} == {100.0}  # raw untouched


def test_earlier_start_extends_raw_history_backwards(store):
    provider = FakeProvider(flat_market(["SPY"], date(2025, 12, 1), date(2026, 1, 30)))
    sync_daily_bars(provider, store, ["SPY"], start=date(2026, 1, 5), end=date(2026, 1, 30), sleep=Sleeper())

    sync_daily_bars(provider, store, ["SPY"], start=date(2025, 12, 1), end=date(2026, 1, 30), sleep=Sleeper())

    assert store.earliest_dates("raw") == {"SPY": date(2025, 12, 1)}
    assert store.earliest_dates("all") == {"SPY": date(2025, 12, 1)}


def test_new_symbol_gets_full_history_while_others_are_incremental(store):
    start, end = date(2026, 1, 5), date(2026, 1, 30)
    provider = FakeProvider(flat_market(["SPY", "NEW"], start, end))
    sync_daily_bars(provider, store, ["SPY"], start=start, end=end, sleep=Sleeper())
    provider.calls.clear()

    sync_daily_bars(provider, store, ["SPY", "NEW"], start=start, end=end, sleep=Sleeper())

    raw_calls = {c.symbols: c.start for c in provider.calls if c.adjustment == "raw"}
    assert raw_calls == {("SPY",): end - RAW_OVERLAP, ("NEW",): start}
    assert store.earliest_dates("raw")["NEW"] == start


# ---------------------------------------------------------------- pacing


def test_pauses_between_calls_but_not_before_the_first(store):
    start, end = date(2024, 6, 3), date(2026, 1, 9)  # three calendar years
    provider = FakeProvider(flat_market(["SPY"], start, end))
    sleeper = Sleeper()

    sync_daily_bars(provider, store, ["SPY"], start=start, end=end, sleep=sleeper, pause_seconds=1.5)

    assert len(provider.calls) == 6  # 3 windows x 2 adjustments
    assert sleeper.pauses == [1.5] * 5


def test_start_after_end_is_rejected(store):
    with pytest.raises(ValueError):
        sync_daily_bars(FakeProvider({}), store, ["SPY"], start=date(2026, 2, 1),
                        end=date(2026, 1, 1), sleep=Sleeper())
