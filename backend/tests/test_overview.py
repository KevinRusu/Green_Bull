"""Tests for assembling the market overview and for the snapshot cache.

No keys, no network, no HTTP: a fake provider, a temporary DuckDB file and an
injected clock stand in for Alpaca, the real database and real time.
"""

import threading
import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta

import pytest

from green_bull.bar_store import DailyBarStore
from green_bull.market_clock import MarketClockError, MarketSession
from green_bull.market_data import (
    DailyBar,
    DailyBarsResult,
    MarketDataError,
    Snapshot,
    SnapshotResult,
)
from green_bull.overview import (
    DATA_SOURCE,
    HISTORY_SESSIONS,
    CachedSnapshots,
    MarketOverview,
    NoClock,
    NoLiveData,
    build_overview,
)
from green_bull.watchlist import Watchlist

NOW = datetime(2026, 12, 10, 15, 30, 12, tzinfo=UTC)
TRADE_TIME = datetime(2026, 12, 10, 15, 30, 9, tzinfo=UTC)
LAST_STORED_DAY = date(2026, 12, 9)

# ---------------------------------------------------------------- helpers


def small_watchlist() -> Watchlist:
    return Watchlist.model_validate(
        {
            "indices": [
                {"name": "S&P 500", "etf": "SPY"},
                {"name": "Nasdaq-100", "etf": "QQQ"},
            ],
            "end_of_day_indices": [{"name": "VIX (volatility)", "symbol": "VIX"}],
            "sectors": [
                {"name": "Information Technology", "etf": "XLK", "stocks": ["AAPL"]},
                {"name": "Energy", "etf": "XLE", "stocks": ["XOM"]},
            ],
            "global_etfs": [{"name": "Japan", "symbol": "EWJ"}],
        }
    )


def snapshot(symbol: str, price: float, previous_close: float | None = 100.0) -> Snapshot:
    return Snapshot(symbol=symbol, price=price, as_of=TRADE_TIME, previous_close=previous_close)


class FakeProvider:
    """Serves the given snapshots, records every call, can be told to fail."""

    def __init__(self, snapshots: dict[str, Snapshot] | None = None,
                 error: Exception | None = None) -> None:
        self.snapshots = snapshots or {}
        self.error = error
        self.calls: list[tuple[str, ...]] = []

    def get_snapshots(self, symbols: Sequence[str]) -> SnapshotResult:
        self.calls.append(tuple(symbols))
        if self.error:
            raise self.error
        data = {s: self.snapshots[s] for s in symbols if s in self.snapshots}
        return SnapshotResult(data, tuple(s for s in symbols if s not in data))

    def get_daily_bars(self, symbols, start, end=None, adjustment="all") -> DailyBarsResult:
        return DailyBarsResult({}, tuple(symbols))


OPEN_SESSION = MarketSession(
    is_open=True,
    next_open=datetime(2026, 12, 11, 14, 30, tzinfo=UTC),
    next_close=datetime(2026, 12, 10, 21, 0, tzinfo=UTC),
    opened_at=datetime(2026, 12, 10, 14, 30, tzinfo=UTC),
    as_of=datetime(2026, 12, 10, 15, 30, 11, tzinfo=UTC),
)


class FakeClock:
    """A `MarketClock` that returns a fixed reading, or raises."""

    def __init__(self, reading: MarketSession = OPEN_SESSION, error: Exception | None = None) -> None:
        self.reading = reading
        self.error = error

    def get_session(self) -> MarketSession:
        if self.error:
            raise self.error
        return self.reading


CLOCK = FakeClock()


def weekdays_ending(end: date, count: int) -> list[date]:
    days, day = [], end
    while len(days) < count:
        if day.weekday() < 5:
            days.append(day)
        day -= timedelta(days=1)
    return sorted(days)


def store_closes(store: DailyBarStore, symbol: str, closes: list[float],
                 adjustment="raw", end: date = LAST_STORED_DAY) -> None:
    """Store one bar per weekday, the last close on `end`."""
    days = weekdays_ending(end, len(closes))
    store.upsert(
        [DailyBar(symbol, d, c, c, c, c, 1000.0, None) for d, c in zip(days, closes)],
        adjustment,
    )


@pytest.fixture
def store(tmp_path):
    with DailyBarStore(tmp_path / "bars.duckdb") as s:
        yield s


def quotes(overview: MarketOverview):
    """Every quote by symbol: indices, sector ETFs and the sectors' stocks."""
    stocks = [stock for sector in overview.sectors for stock in sector.stocks]
    return {q.symbol: q for q in overview.indices + overview.sectors + stocks}


ALL_SYMBOLS = ("SPY", "QQQ", "XLK", "AAPL", "XLE", "XOM")


# ---------------------------------------------------------------- the happy path


def test_live_snapshot_gives_price_change_and_history(store):
    store_closes(store, "SPY", [98.0, 99.0, 100.0])
    provider = FakeProvider({"SPY": snapshot("SPY", price=101.5, previous_close=100.0)})

    overview = build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    spy = quotes(overview)["SPY"]
    assert spy.name == "S&P 500"
    assert spy.price == 101.5
    assert spy.price_source == "live"
    assert spy.price_time == TRADE_TIME
    assert spy.previous_close == 100.0
    assert spy.change == pytest.approx(1.5)
    assert spy.change_pct == pytest.approx(1.5)  # percent: 1.5 means 1.5 %
    assert [p.close for p in spy.history] == [98.0, 99.0, 100.0]  # oldest first
    assert spy.history[-1].date == LAST_STORED_DAY


def test_indices_and_sectors_keep_watchlist_order_and_names(store):
    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    assert [(q.symbol, q.name) for q in overview.indices] == [
        ("SPY", "S&P 500"), ("QQQ", "Nasdaq-100")]
    assert [(q.symbol, q.name) for q in overview.sectors] == [
        ("XLK", "Information Technology"), ("XLE", "Energy")]


def test_response_carries_clock_data_source_and_as_of(store):
    provider = FakeProvider({"SPY": snapshot("SPY", 101.0)})

    overview = build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    assert overview.generated_at == NOW
    assert overview.data_source == DATA_SOURCE
    assert overview.as_of == TRADE_TIME  # the newest trade time among the quotes


def test_provider_is_asked_once_for_indices_sector_etfs_and_their_stocks(store):
    provider = FakeProvider()

    build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    # One call, in watchlist order (each sector ETF, then its stocks).
    # Not the global ETFs, not VIX. The provider splits it into batches of 50.
    assert provider.calls == [("SPY", "QQQ", "XLK", "AAPL", "XLE", "XOM")]


# ---------------------------------------------------------------- sector stocks


def test_each_sector_carries_its_stocks_in_watchlist_order_named_by_ticker(store):
    watchlist = small_watchlist()
    watchlist.sectors[0].stocks.append("MSFT")

    overview = build_overview(watchlist, FakeProvider(), store, NOW, clock=CLOCK)

    assert [[(q.symbol, q.name) for q in s.stocks] for s in overview.sectors] == [
        [("AAPL", "AAPL"), ("MSFT", "MSFT")],  # no company names in the watchlist yet
        [("XOM", "XOM")],
    ]


def test_stock_gets_live_price_and_history_like_an_etf(store):
    store_closes(store, "AAPL", [198.0, 200.0])
    provider = FakeProvider({"AAPL": snapshot("AAPL", price=203.0, previous_close=200.0)})

    aapl = quotes(build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK))["AAPL"]

    assert aapl.price == 203.0
    assert aapl.price_source == "live"
    assert aapl.change_pct == pytest.approx(1.5)
    assert [p.close for p in aapl.history] == [198.0, 200.0]


def test_stock_without_snapshot_falls_back_to_last_close(store):
    store_closes(store, "XOM", [100.0, 98.0])

    xom = quotes(build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK))["XOM"]

    assert xom.price == 98.0
    assert xom.price_source == "last_close"
    assert xom.change_pct == -2.0


def test_stock_with_no_data_is_all_null_and_listed_in_notes(store):
    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    xom = quotes(overview)["XOM"]
    assert xom.price is None and xom.price_source is None and xom.history == []
    assert any(note.startswith("No price for:") and "XOM" in note for note in overview.notes)


def test_as_of_counts_stock_trades_too(store):
    later = TRADE_TIME + timedelta(seconds=2)
    provider = FakeProvider({
        "SPY": snapshot("SPY", 101.0),
        "AAPL": Snapshot(symbol="AAPL", price=203.0, as_of=later, previous_close=200.0),
    })

    assert build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK).as_of == later


# ---------------------------------------------------------------- history


def test_history_is_the_last_30_raw_closes_only(store):
    store_closes(store, "SPY", [float(c) for c in range(1, 41)], adjustment="raw")  # 40 sessions
    store_closes(store, "SPY", [9999.0] * 40, adjustment="all")  # must be ignored

    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    closes = [p.close for p in quotes(overview)["SPY"].history]
    assert len(closes) == HISTORY_SESSIONS == 30
    assert closes == [float(c) for c in range(11, 41)]


# ---------------------------------------------------------------- missing data


def test_symbol_missing_from_snapshots_falls_back_to_last_stored_close(store):
    store_closes(store, "SPY", [98.0, 99.0, 100.0])

    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    spy = quotes(overview)["SPY"]
    assert spy.price == 100.0
    assert spy.price_source == "last_close"
    assert spy.price_time is None  # the close's date is history[-1].date
    assert spy.previous_close == 99.0  # the close before, from the same series
    assert spy.change == pytest.approx(1.0)
    assert spy.change_pct == 1.0101  # (100 / 99 - 1) * 100, rounded to 4 decimals


def test_last_close_with_a_single_stored_session_has_no_change(store):
    store_closes(store, "SPY", [100.0])

    spy = quotes(build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK))["SPY"]

    assert spy.price == 100.0
    assert spy.previous_close is None
    assert spy.change is None
    assert spy.change_pct is None


def test_snapshot_without_previous_close_keeps_price_and_nulls_the_change(store):
    store_closes(store, "SPY", [98.0, 99.0, 100.0])  # the store must NOT fill the gap
    provider = FakeProvider({"SPY": snapshot("SPY", price=101.0, previous_close=None)})

    spy = quotes(build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK))["SPY"]

    assert spy.price == 101.0
    assert spy.price_source == "live"
    assert spy.previous_close is None
    assert spy.change is None
    assert spy.change_pct is None


def test_symbol_with_no_data_anywhere_is_all_null_and_listed_in_notes(store):
    provider = FakeProvider({"SPY": snapshot("SPY", 101.0)})

    overview = build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    xle = quotes(overview)["XLE"]
    assert xle.price is None
    assert xle.price_source is None
    assert xle.price_time is None
    assert xle.change is None
    assert xle.history == []
    assert any("XLE" in note for note in overview.notes)


def test_empty_store_still_serves_live_prices_and_says_history_is_missing(store):
    provider = FakeProvider({s: snapshot(s, 101.0) for s in ALL_SYMBOLS})

    overview = build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    assert len(quotes(overview)) == len(ALL_SYMBOLS)
    assert all(q.price == 101.0 and q.history == [] for q in quotes(overview).values())
    assert any("No stored history" in note for note in overview.notes)


def test_unavailable_store_still_serves_live_prices_and_says_so():
    provider = FakeProvider({"SPY": snapshot("SPY", 101.0)})

    overview = build_overview(small_watchlist(), provider, None, NOW, clock=CLOCK)

    assert quotes(overview)["SPY"].price == 101.0
    assert quotes(overview)["SPY"].history == []
    assert any("Stored history unavailable" in note for note in overview.notes)


def test_provider_error_falls_back_to_stored_closes_with_a_note(store, caplog):
    store_closes(store, "SPY", [99.0, 100.0])
    provider = FakeProvider(error=MarketDataError("Alpaca refused the request (HTTP 401)."))

    overview = build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK)

    assert quotes(overview)["SPY"].price == 100.0
    assert quotes(overview)["SPY"].price_source == "last_close"
    assert any("Live prices unavailable" in note for note in overview.notes)
    assert "401" in caplog.text  # the loud signal stays in the log


def test_no_live_data_provider_gives_no_as_of_and_a_note(store):
    store_closes(store, "SPY", [99.0, 100.0])

    overview = build_overview(small_watchlist(), NoLiveData(), store, NOW, clock=CLOCK)

    assert overview.as_of is None
    assert quotes(overview)["SPY"].price_source == "last_close"
    assert any("Live prices unavailable" in note for note in overview.notes)


def test_a_complete_overview_has_no_notes(store):
    for symbol in ALL_SYMBOLS:
        store_closes(store, symbol, [99.0, 100.0])
    provider = FakeProvider({s: snapshot(s, 101.0) for s in ALL_SYMBOLS})

    assert build_overview(small_watchlist(), provider, store, NOW, clock=CLOCK).notes == []


def test_json_uses_null_for_missing_values_and_keeps_every_key(store):
    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    body = overview.model_dump(mode="json")
    spy, xlk = body["indices"][0], body["sectors"][0]

    quote_keys = {"symbol", "name", "price", "price_source", "price_time",
                  "previous_close", "change", "change_pct", "history"}
    assert spy["price"] is None
    assert set(spy) == quote_keys
    assert set(xlk) == quote_keys | {"stocks"}  # a sector is a quote plus its stocks
    assert set(xlk["stocks"][0]) == quote_keys  # stocks have no nested "stocks"
    assert set(body) == {"generated_at", "as_of", "session", "data_source", "notes",
                         "indices", "sectors"}
    assert set(body["session"]) == {"is_open", "next_open", "next_close", "opened_at", "as_of"}


# ---------------------------------------------------------------- the market session


def test_session_comes_from_the_clock(store):
    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=CLOCK)

    session = overview.session
    assert session is not None
    assert (session.is_open, session.next_open, session.next_close, session.opened_at, session.as_of) == (
        True, OPEN_SESSION.next_open, OPEN_SESSION.next_close, OPEN_SESSION.opened_at, OPEN_SESSION.as_of,
    )


def test_closed_session_serializes_opened_at_as_null(store):
    closed = MarketSession(is_open=False, next_open=OPEN_SESSION.next_open,
                           next_close=OPEN_SESSION.next_close, opened_at=None, as_of=OPEN_SESSION.as_of)

    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=FakeClock(closed))

    body = overview.model_dump(mode="json")
    assert body["session"]["is_open"] is False
    assert body["session"]["opened_at"] is None


def test_clock_error_gives_a_null_session_and_a_note(store, caplog):
    clock = FakeClock(error=MarketClockError("Alpaca market clock failed (HTTP 500)."))

    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=clock)

    assert overview.session is None
    assert any("Market session unknown" in note for note in overview.notes)
    assert "HTTP 500" in caplog.text  # the reason stays in the log


def test_no_clock_gives_a_null_session_and_a_note(store):
    overview = build_overview(small_watchlist(), FakeProvider(), store, NOW, clock=NoClock())

    assert overview.session is None
    assert any("Market session unknown" in note for note in overview.notes)


# ---------------------------------------------------------------- the snapshot cache


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class CountingProvider(FakeProvider):
    def __init__(self, delay: float = 0.0) -> None:
        super().__init__({"SPY": snapshot("SPY", 101.0)})
        self.delay = delay

    def get_snapshots(self, symbols):
        time.sleep(self.delay)
        return super().get_snapshots(symbols)


def test_cache_reuses_a_fresh_result_without_calling_the_provider():
    inner, clock = CountingProvider(), Clock()
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=clock)

    first = cache.get_snapshots(["SPY"])
    clock.now += 9.9
    second = cache.get_snapshots(["SPY"])

    assert len(inner.calls) == 1
    assert second == first


def test_cache_calls_the_provider_again_once_the_ttl_has_passed():
    inner, clock = CountingProvider(), Clock()
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=clock)

    cache.get_snapshots(["SPY"])
    clock.now += 10.0  # exactly the TTL counts as expired
    cache.get_snapshots(["SPY"])

    assert len(inner.calls) == 2


def test_cache_key_ignores_symbol_order_but_not_the_symbol_set():
    inner, clock = CountingProvider(), Clock()
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=clock)

    cache.get_snapshots(["SPY", "QQQ"])
    cache.get_snapshots(["QQQ", "SPY"])  # same set: cached
    cache.get_snapshots(["SPY"])  # different set: a new call

    assert len(inner.calls) == 2


def test_cache_does_not_store_failures():
    inner, clock = CountingProvider(), Clock()
    inner.error = MarketDataError("boom")
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=clock)

    with pytest.raises(MarketDataError):
        cache.get_snapshots(["SPY"])
    inner.error = None
    result = cache.get_snapshots(["SPY"])  # retried at once, not served from the cache

    assert result.data["SPY"].price == 101.0
    assert len(inner.calls) == 2


def test_cache_passes_daily_bars_straight_through():
    class Bars(CountingProvider):
        def get_daily_bars(self, symbols, start, end=None, adjustment="all"):
            self.bar_calls = getattr(self, "bar_calls", 0) + 1
            return DailyBarsResult({}, tuple(symbols))

    inner = Bars()
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=Clock())

    cache.get_daily_bars(["SPY"], date(2026, 1, 1), date(2026, 1, 31))
    cache.get_daily_bars(["SPY"], date(2026, 1, 1), date(2026, 1, 31))

    assert inner.bar_calls == 2


def test_simultaneous_requests_share_one_provider_call():
    inner = CountingProvider(delay=0.05)  # slow enough that all threads overlap
    cache = CachedSnapshots(inner, ttl_seconds=10, clock=Clock())
    start = threading.Barrier(8)

    def request():
        start.wait()
        return cache.get_snapshots(["SPY"])

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _: request(), range(8)))

    assert len(inner.calls) == 1
    assert all(r == results[0] for r in results)


def test_no_live_data_reports_every_symbol_missing():
    result = NoLiveData().get_snapshots(["SPY", "QQQ", "SPY"])

    assert result.data == {}
    assert result.missing == ("SPY", "QQQ")
