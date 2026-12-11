"""The market clock: is the US equity market open now, and when does that change?

`MarketClock` is what the rest of the app depends on. `AlpacaMarketClock` is the
phase 1 implementation, reading Alpaca's market clock (and, while the market is
open, today's calendar day for the open time). Later providers implement the
same one method: IBKR from a contract's trading hours, replay mode from the
recorded session it plays back. No Alpaca type crosses the interface.

Why a clock from the broker and not hard-coded hours: holidays, half days and
closures announced at short notice (for example a national day of mourning)
all arrive in `next_open` / `next_close`, so nothing here knows "09:30-16:00".

Paper only (CLAUDE.md hard rule): the clock is part of Alpaca's Trading API,
and `from_settings` always builds the client with `paper=True`, so it talks to
paper-api.alpaca.markets. The setting is never read for this, so no
configuration can point it at the live host.
"""

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

import requests  # alpaca-py's HTTP library: network failures arrive as its exceptions
from alpaca.common.exceptions import APIError
from alpaca.trading.client import TradingClient
from alpaca.trading.requests import GetCalendarRequest

from green_bull.credentials import require_alpaca_keys
from green_bull.settings import Settings

log = logging.getLogger(__name__)

NEW_YORK = ZoneInfo("America/New_York")

# The session changes only at the next open or close, so a reading stays good
# until then. Re-read at least hourly anyway, to pick up a closure announced
# after the reading (Alpaca updates its calendar for those).
CLOCK_MAX_AGE = timedelta(hours=1)

# Right at a transition, Alpaca may still answer with the old reading for a
# moment (its next open or close then lies in the past). Keep such a reading
# only this long, then ask again.
STALE_READING_RETRY = timedelta(seconds=10)


# ---------------------------------------------------------------- our types


@dataclass(frozen=True, slots=True)
class MarketSession:
    """One reading of the US equity market clock. All times are UTC and timezone-aware."""

    is_open: bool  # the regular session (09:30-16:00 New York on a normal day)
    next_open: datetime
    next_close: datetime
    # When the current session opened; None while closed. Lets the dashboard
    # avoid calling the feed "delayed" in the first seconds after the open.
    opened_at: datetime | None
    as_of: datetime  # the clock's own time when it answered


class MarketClockError(Exception):
    """The clock could not be read. Never contains key values."""


class MarketClock(Protocol):
    """Anything with this method is a market clock."""

    def get_session(self) -> MarketSession: ...


# ---------------------------------------------------------------- Alpaca


class _AlpacaTradingClient(Protocol):
    """The two alpaca-py methods we use. Tests pass a fake with the same methods."""

    def get_clock(self): ...

    def get_calendar(self, filters: GetCalendarRequest | None = None): ...


class AlpacaMarketClock:
    """`MarketClock` backed by Alpaca's Trading API: `GET /v2/clock`, plus
    `GET /v2/calendar` for today while the market is open.

    Every failure (bad keys, rate limit, server error, no network) raises
    MarketClockError: the caller shows "session unknown" rather than guessing.
    """

    def __init__(self, client: _AlpacaTradingClient) -> None:
        self._client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> "AlpacaMarketClock":
        key, secret = require_alpaca_keys(settings)
        # paper=True is fixed here on purpose: see the module docstring.
        return cls(TradingClient(key, secret, paper=True))

    def get_session(self) -> MarketSession:
        try:
            clock = self._client.get_clock()
            opened_at = self._opened_at(clock.timestamp) if clock.is_open else None
        except APIError as err:
            # Only the status code: the error's request object carries the keys.
            raise MarketClockError(f"Alpaca market clock failed (HTTP {err.status_code}).") from None
        except requests.RequestException as err:
            raise MarketClockError(f"Alpaca market clock unreachable ({type(err).__name__}).") from None
        return MarketSession(
            is_open=clock.is_open,
            next_open=clock.next_open.astimezone(UTC),
            next_close=clock.next_close.astimezone(UTC),
            opened_at=opened_at,
            as_of=clock.timestamp.astimezone(UTC),
        )

    def _opened_at(self, clock_time: datetime) -> datetime | None:
        """Today's open from the calendar; today is the clock's New York day."""
        today: date = clock_time.astimezone(NEW_YORK).date()
        days = self._client.get_calendar(GetCalendarRequest(start=today, end=today))
        for day in days:
            if day.date == today:
                # alpaca-py builds `open` from "HH:MM" without a zone: it is New York time.
                return day.open.replace(tzinfo=NEW_YORK).astimezone(UTC)
        log.warning("Market is open but the calendar has no entry for %s", today)
        return None


# ---------------------------------------------------------------- cache


class CachedClock:
    """A `MarketClock` that keeps a reading until it can have changed.

    - A reading is kept until its next transition (next_close while open,
      next_open while closed), and at most `max_age`. Exactly the expiry time
      counts as expired.
    - A reading whose transition already lies in the past is kept only
      `stale_retry`, then the clock is asked again.
    - A failed read raises and is not remembered, so the next request retries.
    - One lock covers check-and-fetch, so simultaneous requests share one call
      (endpoints run in a thread pool, as in `CachedSnapshots`).
    - The clock is wall time (`now`), not `time.monotonic`: expiry is a moment
      in the day such as 16:00 New York, not a duration.
    """

    def __init__(
        self,
        inner: MarketClock,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        max_age: timedelta = CLOCK_MAX_AGE,
        stale_retry: timedelta = STALE_READING_RETRY,
    ) -> None:
        self._inner = inner
        self._now = now  # injectable so tests move time without sleeping
        self._max_age = max_age
        self._stale_retry = stale_retry
        self._entry: tuple[datetime, MarketSession] | None = None  # (expires, reading)
        self._lock = threading.Lock()

    def get_session(self) -> MarketSession:
        with self._lock:
            now = self._now()
            if self._entry is not None and now < self._entry[0]:
                return self._entry[1]
            reading = self._inner.get_session()  # may raise: then nothing is stored
            self._entry = (self._expiry(reading, now), reading)
            return reading

    def _expiry(self, reading: MarketSession, now: datetime) -> datetime:
        transition = reading.next_close if reading.is_open else reading.next_open
        if transition <= now:
            return now + self._stale_retry
        return min(transition, now + self._max_age)
