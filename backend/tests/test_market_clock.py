"""Tests for the market clock: is the US equity market open, and when does that change?

A fake trading client stands in for alpaca-py's `TradingClient`, so no keys and
no network are needed. It returns real alpaca-py models built from JSON shaped
like Alpaca's responses. All times are invented.
"""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import pytest
import requests
from alpaca.common.enums import BaseURL
from alpaca.common.exceptions import APIError
from alpaca.trading.models import Calendar, Clock

from green_bull.credentials import MissingSettingError
from green_bull.market_clock import (
    CLOCK_MAX_AGE,
    STALE_READING_RETRY,
    AlpacaMarketClock,
    CachedClock,
    MarketClockError,
    MarketSession,
)
from green_bull.settings import Settings

SECRET = "super-secret-key-value"

# ---------------------------------------------------------------- helpers


def api_error(status: int) -> APIError:
    """An APIError like alpaca-py raises; the fake request carries a key, as the real one does."""
    http_error = SimpleNamespace(
        response=SimpleNamespace(status_code=status),
        request=SimpleNamespace(headers={"APCA-API-KEY-ID": SECRET}),
    )
    return APIError('{"message": "boom"}', http_error)


def alpaca_clock(is_open: bool, timestamp: str, next_open: str, next_close: str) -> Clock:
    """Alpaca's /v2/clock answer. Times carry New York offsets, as in Alpaca's docs."""
    return Clock(timestamp=timestamp, is_open=is_open, next_open=next_open, next_close=next_close)


def alpaca_day(day: str, open_: str = "09:30", close: str = "16:00") -> Calendar:
    """One /v2/calendar day: HH:MM times without a zone (alpaca-py makes them naive datetimes)."""
    return Calendar(date=day, open=open_, close=close, session_open="0400",
                    session_close="2000", settlement_date=day)


# Thursday 10 Dec 2026, 13:45:52 in New York (EST, UTC-5), market open.
OPEN_CLOCK = alpaca_clock(
    True,
    timestamp="2026-12-10T13:45:52.123456789-05:00",
    next_open="2026-12-11T09:30:00-05:00",
    next_close="2026-12-10T16:00:00-05:00",
)
# Thursday evening, market closed until Friday's open.
CLOSED_CLOCK = alpaca_clock(
    False,
    timestamp="2026-12-10T18:00:00-05:00",
    next_open="2026-12-11T09:30:00-05:00",
    next_close="2026-12-11T16:00:00-05:00",
)


class FakeTradingClient:
    """The two alpaca-py methods we use. Records calls; answers or raises as told."""

    def __init__(self, clock=OPEN_CLOCK, days=None, clock_error=None, calendar_error=None):
        self.clock = clock
        self.days = [alpaca_day("2026-12-10")] if days is None else days
        self.clock_error = clock_error
        self.calendar_error = calendar_error
        self.clock_calls = 0
        self.calendar_requests = []

    def get_clock(self):
        self.clock_calls += 1
        if self.clock_error:
            raise self.clock_error
        return self.clock

    def get_calendar(self, filters=None):
        self.calendar_requests.append(filters)
        if self.calendar_error:
            raise self.calendar_error
        return self.days


# ---------------------------------------------------------------- AlpacaMarketClock


def test_open_market_maps_the_clock_and_takes_the_open_time_from_todays_calendar():
    client = FakeTradingClient()
    session = AlpacaMarketClock(client).get_session()

    assert session == MarketSession(
        is_open=True,
        next_open=datetime(2026, 12, 11, 14, 30, tzinfo=UTC),
        next_close=datetime(2026, 12, 10, 21, 0, tzinfo=UTC),
        opened_at=datetime(2026, 12, 10, 14, 30, tzinfo=UTC),  # 09:30 New York
        as_of=datetime(2026, 12, 10, 18, 45, 52, 123456, tzinfo=UTC),
    )
    # Every time is timezone-aware, so it serializes with an offset.
    assert all(t.tzinfo is not None for t in (session.next_open, session.next_close,
                                               session.opened_at, session.as_of))


def test_calendar_is_asked_for_the_clocks_new_york_day_only():
    client = FakeTradingClient()
    AlpacaMarketClock(client).get_session()

    [request] = client.calendar_requests
    assert (request.start, request.end) == (date(2026, 12, 10), date(2026, 12, 10))


def test_a_late_open_comes_from_the_calendar_not_from_a_fixed_0930():
    client = FakeTradingClient(days=[alpaca_day("2026-12-10", open_="10:30")])
    session = AlpacaMarketClock(client).get_session()
    assert session.opened_at == datetime(2026, 12, 10, 15, 30, tzinfo=UTC)


def test_a_half_day_close_comes_straight_from_the_clock():
    half_day = alpaca_clock(
        True,
        timestamp="2026-11-27T10:00:00-05:00",
        next_open="2026-11-30T09:30:00-05:00",
        next_close="2026-11-27T13:00:00-05:00",
    )
    client = FakeTradingClient(clock=half_day, days=[alpaca_day("2026-11-27", close="13:00")])
    session = AlpacaMarketClock(client).get_session()
    assert session.next_close == datetime(2026, 11, 27, 18, 0, tzinfo=UTC)


def test_closed_market_has_no_open_time_and_skips_the_calendar_call():
    client = FakeTradingClient(clock=CLOSED_CLOCK)
    session = AlpacaMarketClock(client).get_session()

    assert session.is_open is False
    assert session.opened_at is None
    assert client.calendar_requests == []


def test_open_market_without_a_calendar_day_still_answers_without_an_open_time():
    client = FakeTradingClient(days=[])
    session = AlpacaMarketClock(client).get_session()
    assert session.is_open is True
    assert session.opened_at is None


@pytest.mark.parametrize("status", [401, 403, 429, 500])
def test_api_errors_become_market_clock_errors_without_the_key(status):
    client = FakeTradingClient(clock_error=api_error(status))
    with pytest.raises(MarketClockError) as err:
        AlpacaMarketClock(client).get_session()
    assert str(status) in str(err.value)
    assert SECRET not in str(err.value)
    assert err.value.__cause__ is None  # `from None`: the APIError (with the key) is not chained


def test_a_failed_calendar_call_fails_the_reading():
    client = FakeTradingClient(calendar_error=api_error(500))
    with pytest.raises(MarketClockError):
        AlpacaMarketClock(client).get_session()


def test_a_network_failure_becomes_a_market_clock_error():
    client = FakeTradingClient(clock_error=requests.ConnectionError("no route to host"))
    with pytest.raises(MarketClockError):
        AlpacaMarketClock(client).get_session()


def test_from_settings_always_uses_the_paper_trading_host():
    settings = Settings(_env_file=None, alpaca_api_key="k", alpaca_secret_key="s")
    clock = AlpacaMarketClock.from_settings(settings)
    assert clock._client._base_url == BaseURL.TRADING_PAPER
    assert str(BaseURL.TRADING_PAPER.value) == "https://paper-api.alpaca.markets"


def test_from_settings_without_keys_names_the_missing_setting():
    with pytest.raises(MissingSettingError, match="ALPACA_API_KEY"):
        # Explicit empty keys: _env_file=None skips .env but not exported variables.
        AlpacaMarketClock.from_settings(
            Settings(_env_file=None, alpaca_api_key="", alpaca_secret_key="")
        )


# ---------------------------------------------------------------- CachedClock


def session(is_open: bool, next_open: datetime, next_close: datetime) -> MarketSession:
    return MarketSession(is_open=is_open, next_open=next_open, next_close=next_close,
                         opened_at=None, as_of=datetime(2026, 12, 10, 18, 0, tzinfo=UTC))


T0 = datetime(2026, 12, 10, 14, 0, tzinfo=UTC)  # 09:00 New York, before the open


class CountingClock:
    """A `MarketClock` returning a fixed reading (or raising), counting calls."""

    def __init__(self, reading=None, error=None):
        self.reading = reading
        self.error = error
        self.calls = 0

    def get_session(self):
        self.calls += 1
        if self.error:
            raise self.error
        return self.reading


class Now:
    """A movable wall clock, so tests move time without sleeping."""

    def __init__(self, value: datetime):
        self.value = value

    def __call__(self) -> datetime:
        return self.value


def test_cache_keeps_a_closed_reading_until_the_next_open():
    opens = T0 + timedelta(minutes=30)
    inner = CountingClock(session(False, next_open=opens, next_close=opens + timedelta(hours=6, minutes=30)))
    now = Now(T0)
    cached = CachedClock(inner, now=now)

    cached.get_session()
    now.value = opens - timedelta(microseconds=1)
    cached.get_session()
    assert inner.calls == 1

    now.value = opens  # exactly the transition counts as expired
    cached.get_session()
    assert inner.calls == 2


def test_cache_keeps_an_open_reading_until_the_close():
    closes = T0 + timedelta(minutes=20)
    inner = CountingClock(session(True, next_open=T0 + timedelta(days=1), next_close=closes))
    now = Now(T0)
    cached = CachedClock(inner, now=now)

    cached.get_session()
    now.value = closes - timedelta(seconds=1)
    cached.get_session()
    assert inner.calls == 1
    now.value = closes
    cached.get_session()
    assert inner.calls == 2


def test_cache_rereads_at_least_every_max_age_even_over_a_weekend():
    inner = CountingClock(session(False, next_open=T0 + timedelta(days=3), next_close=T0 + timedelta(days=3, hours=7)))
    now = Now(T0)
    cached = CachedClock(inner, now=now)

    cached.get_session()
    now.value = T0 + CLOCK_MAX_AGE - timedelta(seconds=1)
    cached.get_session()
    assert inner.calls == 1
    now.value = T0 + CLOCK_MAX_AGE
    cached.get_session()
    assert inner.calls == 2


def test_a_reading_whose_transition_has_passed_is_kept_only_briefly():
    # Right at the open, Alpaca may still answer with the closed reading for a moment.
    inner = CountingClock(session(False, next_open=T0, next_close=T0 + timedelta(hours=6, minutes=30)))
    now = Now(T0 + timedelta(seconds=1))
    cached = CachedClock(inner, now=now)

    cached.get_session()
    now.value += STALE_READING_RETRY - timedelta(microseconds=1)
    cached.get_session()
    assert inner.calls == 1
    now.value += timedelta(microseconds=1)
    cached.get_session()
    assert inner.calls == 2


def test_cache_does_not_store_failures():
    inner = CountingClock(error=MarketClockError("down"))
    cached = CachedClock(inner, now=Now(T0))

    for _ in range(2):
        with pytest.raises(MarketClockError):
            cached.get_session()
    assert inner.calls == 2

    inner.error = None
    inner.reading = session(False, next_open=T0 + timedelta(hours=1), next_close=T0 + timedelta(hours=8))
    assert cached.get_session() is inner.reading


def test_simultaneous_requests_share_one_clock_call():
    class SlowClock(CountingClock):
        def get_session(self):
            time.sleep(0.05)  # long enough for the other threads to arrive
            return super().get_session()

    inner = SlowClock(session(False, next_open=T0 + timedelta(hours=1), next_close=T0 + timedelta(hours=8)))
    cached = CachedClock(inner, now=Now(T0))
    start = threading.Barrier(4)

    def call():
        start.wait()
        return cached.get_session()

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: call(), range(4)))

    assert inner.calls == 1
    assert all(r is results[0] for r in results)
