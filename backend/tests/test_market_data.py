"""Tests for the market data service.

A fake Alpaca client stands in for the real one, so no keys and no network are
needed. The fake returns real alpaca-py model objects built from JSON shaped
like Alpaca's API responses, so the mapping code sees what it sees in production.
"""

from datetime import UTC, date, datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from alpaca.common.exceptions import APIError
from alpaca.data.enums import Adjustment, DataFeed
from alpaca.data.models import BarSet
from alpaca.data.models import Snapshot as AlpacaSnapshot
from alpaca.data.timeframe import TimeFrameUnit

from green_bull.market_data import (
    MAX_SYMBOLS_PER_REQUEST,
    AlpacaMarketData,
    DailyBar,
    MarketDataError,
    Snapshot,
    chunked,
)

NEW_YORK = ZoneInfo("America/New_York")
SECRET = "super-secret-key-value"

# ---------------------------------------------------------------- helpers


def api_error(status: int) -> APIError:
    """An APIError like alpaca-py raises; the fake request carries a key, as the real one does."""
    http_error = SimpleNamespace(
        response=SimpleNamespace(status_code=status),
        request=SimpleNamespace(headers={"APCA-API-KEY-ID": SECRET}),
    )
    return APIError('{"message": "boom"}', http_error)


def raw_bar(ts: str, close: float, **extra) -> dict:
    """One bar in Alpaca's JSON shape (single-letter keys)."""
    return {"t": ts, "o": close - 1, "h": close + 1, "l": close - 2, "c": close,
            "v": 1000, "n": 10, "vw": close - 0.5, **extra}


def raw_snapshot(
    price: float = 101.0,
    trade_ts: str = "2026-12-09T15:30:00Z",
    daily: dict | None = None,
    prev: dict | None = None,
) -> dict:
    return {
        "latestTrade": {"t": trade_ts, "p": price, "s": 100, "x": "V", "i": 1, "c": ["@"], "z": "A"},
        "dailyBar": daily if daily is not None else raw_bar("2026-12-09T05:00:00Z", 101.0),
        "prevDailyBar": prev if prev is not None else raw_bar("2026-12-08T05:00:00Z", 100.0),
    }


class FakeClient:
    """Records every request; answers from canned data or raises a canned error.

    `snapshots` maps symbol -> raw snapshot JSON (missing symbol = not returned).
    `bars` maps symbol -> list of raw bars.
    `fail` maps a symbol -> APIError: any request containing that symbol raises it.
    """

    def __init__(self, snapshots=None, bars=None, fail=None):
        self.snapshots = snapshots or {}
        self.bars = bars or {}
        self.fail = fail or {}
        self.snapshot_requests = []
        self.bar_requests = []

    def _maybe_fail(self, symbols):
        for symbol in symbols:
            if symbol in self.fail:
                raise self.fail[symbol]

    def get_stock_snapshot(self, request):
        self.snapshot_requests.append(request)
        self._maybe_fail(request.symbol_or_symbols)
        return {
            s: AlpacaSnapshot(s, self.snapshots[s])
            for s in request.symbol_or_symbols
            if s in self.snapshots
        }

    def get_stock_bars(self, request):
        self.bar_requests.append(request)
        self._maybe_fail(request.symbol_or_symbols)
        return BarSet({s: self.bars[s] for s in request.symbol_or_symbols if s in self.bars})


def provider(client: FakeClient, today: date = date(2026, 12, 10)) -> AlpacaMarketData:
    return AlpacaMarketData(client, today=lambda: today)


# ---------------------------------------------------------------- chunked


def test_chunked_splits_in_order_with_a_short_last_chunk():
    assert chunked(["A", "B", "C", "D", "E"], 2) == [["A", "B"], ["C", "D"], ["E"]]


def test_chunked_empty_gives_no_chunks():
    assert chunked([], 50) == []


def test_chunked_rejects_size_below_one():
    with pytest.raises(ValueError):
        chunked(["A"], 0)


# ---------------------------------------------------------------- snapshots: batching


def test_snapshots_are_requested_in_batches_on_the_iex_feed():
    symbols = [f"S{i}" for i in range(MAX_SYMBOLS_PER_REQUEST + 1)]
    client = FakeClient()
    provider(client).get_snapshots(symbols)

    assert [len(r.symbol_or_symbols) for r in client.snapshot_requests] == [MAX_SYMBOLS_PER_REQUEST, 1]
    assert all(r.feed == DataFeed.IEX for r in client.snapshot_requests)


def test_duplicate_symbols_are_requested_once():
    client = FakeClient(snapshots={"SPY": raw_snapshot()})
    provider(client).get_snapshots(["SPY", "SPY"])
    assert client.snapshot_requests[0].symbol_or_symbols == ["SPY"]


def test_empty_symbol_list_makes_no_request():
    client = FakeClient()
    result = provider(client).get_snapshots([])
    assert client.snapshot_requests == []
    assert result.data == {} and result.missing == ()


# ---------------------------------------------------------------- snapshots: mapping


def test_snapshot_maps_price_time_and_previous_close():
    client = FakeClient(snapshots={"SPY": raw_snapshot(price=101.0)})
    snap = provider(client).get_snapshots(["SPY"]).data["SPY"]

    assert snap == Snapshot(
        symbol="SPY",
        price=101.0,
        as_of=datetime(2026, 12, 9, 15, 30, tzinfo=UTC),
        previous_close=100.0,  # prevDailyBar: today's dailyBar is the running session
    )
    assert snap.change == pytest.approx(1.0)
    assert snap.change_pct == pytest.approx(1.0)


def test_before_the_open_previous_close_is_the_last_daily_bar():
    # Pre-market trade on 12-10; the newest daily bar is still 12-09's completed session.
    client = FakeClient(snapshots={"SPY": raw_snapshot(price=102.0, trade_ts="2026-12-10T13:00:00Z")})
    snap = provider(client).get_snapshots(["SPY"]).data["SPY"]
    assert snap.previous_close == 101.0


def test_change_is_none_without_previous_close():
    snap = Snapshot(symbol="X", price=10.0, as_of=datetime(2026, 1, 1, tzinfo=UTC), previous_close=None)
    assert snap.change is None and snap.change_pct is None


# ---------------------------------------------------------------- snapshots: missing and failures


def test_symbol_absent_from_response_is_missing():
    client = FakeClient(snapshots={"SPY": raw_snapshot()})
    result = provider(client).get_snapshots(["SPY", "NOPE"])
    assert set(result.data) == {"SPY"}
    assert result.missing == ("NOPE",)


def test_snapshot_without_a_trade_is_missing():
    no_trade = raw_snapshot()
    del no_trade["latestTrade"]
    client = FakeClient(snapshots={"SPY": no_trade})
    assert provider(client).get_snapshots(["SPY"]).missing == ("SPY",)


def test_failed_batch_marks_only_its_symbols_missing():
    first = [f"A{i}" for i in range(MAX_SYMBOLS_PER_REQUEST)]
    client = FakeClient(
        snapshots={"B0": raw_snapshot()},
        fail={"A0": api_error(500)},
    )
    result = provider(client).get_snapshots(first + ["B0"])

    assert set(result.data) == {"B0"}
    assert result.missing == tuple(first)


@pytest.mark.parametrize("status", [401, 403])
def test_auth_errors_raise_without_leaking_the_key(status):
    client = FakeClient(fail={"SPY": api_error(status)})
    with pytest.raises(MarketDataError) as err:
        provider(client).get_snapshots(["SPY"])
    assert str(status) in str(err.value)
    assert SECRET not in str(err.value)
    assert SECRET not in repr(err.value)


# ---------------------------------------------------------------- daily bars


def test_daily_bars_request_parameters():
    client = FakeClient()
    provider(client).get_daily_bars(["SPY"], start=date(2026, 12, 1))

    request = client.bar_requests[0]
    assert request.feed == DataFeed.SIP
    assert request.adjustment == Adjustment.ALL
    assert request.timeframe.amount_value == 1
    assert request.timeframe.unit_value == TimeFrameUnit.Day
    assert request.limit is None  # Alpaca's limit counts bars across all symbols: never use it
    # alpaca-py stores times as naive UTC. Start = midnight New York on the start day...
    assert request.start == datetime(2026, 12, 1, 5, 0)
    # ...and end = the end of *yesterday* in New York, so only completed sessions come back.
    assert request.end == datetime(2026, 12, 10, 4, 59, 59)


def test_daily_bars_explicit_end_and_raw_adjustment():
    client = FakeClient()
    provider(client).get_daily_bars(["SPY"], start=date(2026, 7, 1), end=date(2026, 7, 2), adjustment="raw")

    request = client.bar_requests[0]
    assert request.adjustment == Adjustment.RAW
    assert request.end == datetime(2026, 7, 3, 3, 59, 59)  # summer: New York is UTC-4


def test_start_after_end_is_rejected():
    with pytest.raises(ValueError):
        provider(FakeClient()).get_daily_bars(["SPY"], start=date(2026, 12, 5), end=date(2026, 12, 1))


def test_daily_bars_are_batched():
    symbols = [f"S{i}" for i in range(MAX_SYMBOLS_PER_REQUEST + 1)]
    client = FakeClient()
    provider(client).get_daily_bars(symbols, start=date(2026, 12, 1))
    assert [len(r.symbol_or_symbols) for r in client.bar_requests] == [MAX_SYMBOLS_PER_REQUEST, 1]


def test_daily_bar_dates_are_new_york_trading_days_across_dst():
    # Alpaca stamps a daily bar at midnight New York: 04:00 UTC in summer, 05:00 UTC in winter.
    bars = [raw_bar("2026-03-06T05:00:00Z", 100.0), raw_bar("2026-03-09T04:00:00Z", 101.0)]
    client = FakeClient(bars={"SPY": bars})
    result = provider(client).get_daily_bars(["SPY"], start=date(2026, 3, 6), end=date(2026, 3, 9))

    assert [b.date for b in result.data["SPY"]] == [date(2026, 3, 6), date(2026, 3, 9)]
    assert result.data["SPY"][1] == DailyBar(
        symbol="SPY", date=date(2026, 3, 9),
        open=100.0, high=102.0, low=99.0, close=101.0, volume=1000.0, vwap=100.5,
    )


def test_symbol_without_bars_is_missing_and_failures_isolated():
    first = [f"A{i}" for i in range(MAX_SYMBOLS_PER_REQUEST)]
    client = FakeClient(
        bars={"B0": [raw_bar("2026-12-01T05:00:00Z", 50.0)]},
        fail={"A0": api_error(503)},
    )
    result = provider(client).get_daily_bars(first + ["B0", "B1"], start=date(2026, 12, 1))

    assert set(result.data) == {"B0"}
    assert result.missing == tuple(first + ["B1"])


def test_daily_bars_auth_error_raises():
    client = FakeClient(fail={"SPY": api_error(401)})
    with pytest.raises(MarketDataError):
        provider(client).get_daily_bars(["SPY"], start=date(2026, 12, 1))


# ---------------------------------------------------------------- construction


def test_default_today_is_the_new_york_date():
    p = AlpacaMarketData(FakeClient())
    assert p.today() == datetime.now(NEW_YORK).date()
