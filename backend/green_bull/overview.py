"""The market overview: indices, sector ETFs and each sector's largest stocks, with a
live price, the change since the previous close, and a short history of closes,
plus the market session (open or closed, next open and close)
(`GET /api/market/overview`).

Where each number comes from:
- price and change: the live snapshot (IEX, ADR 0002). If a symbol has no
  snapshot, the last stored close, and the change between the last two stored closes.
- history: raw (as traded) closes from the local DuckDB store, never adjusted
  ones, so a sparkline ends at the quoted price.
- Numbers are never mixed between sources: a change comes from one source or is null.

This module has no FastAPI in it, so the rules above are tested without HTTP.

Data licensing (ARCHITECTURE.md section 5): this is Alpaca data, for personal
use on this machine only. It must never be shown on a public site; the API
therefore runs on 127.0.0.1 only, and every response says so in `data_source`.
"""

import logging
import threading
import time
import datetime as dt
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from green_bull.bar_store import DailyBarStore
from green_bull.market_clock import MarketClock, MarketClockError
from green_bull.market_data import (
    DailyBarsResult,
    MarketDataError,
    MarketDataProvider,
    SnapshotResult,
)
from green_bull.watchlist import Watchlist

log = logging.getLogger(__name__)

# The dashboard polls every 15-30 s (ARCHITECTURE.md section 2). A 10 s cache means
# every poll gets fresh data, while any number of tabs share one fetch. A fetch is
# 70 symbols (4 indices + 11 sector ETFs + 55 stocks), which the provider splits
# into 2 calls of at most 50 (ADR 0002): at most 12 calls a minute, against 200.
SNAPSHOT_TTL_SECONDS = 10.0

HISTORY_SESSIONS = 30
# 30 sessions are about 42 calendar days; 60 leaves room for holidays and gaps.
HISTORY_LOOKBACK_DAYS = 60

DATA_SOURCE = (
    "Alpaca (IEX real-time snapshots, SIP daily bars). "
    "Personal use only: do not display or redistribute publicly."
)

# ---------------------------------------------------------------- the response (public shape)


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True)


class ClosePoint(_Model):
    # `dt.date`, not `date`: inside this class the field name `date` would shadow the type.
    date: dt.date = Field(description="New York trading day.")
    close: float = Field(description="Raw close: the price as traded, not adjusted.")


class Quote(_Model):
    symbol: str = Field(description="The ticker. Indices are priced through an ETF proxy: S&P 500 is SPY.")
    name: str = Field(description="Index or sector name; for a sector stock, its ticker for now.")
    price: float | None = Field(description="Latest trade price, or the last stored close if there is no live price.")
    price_source: Literal["live", "last_close"] | None = Field(
        description="'live': latest IEX trade. 'last_close': newest stored close (see history). null: no price."
    )
    price_time: datetime | None = Field(
        description="Time of the latest trade (UTC). null unless price_source is 'live'; "
        "for 'last_close' the date is the last point of history."
    )
    previous_close: float | None
    change: float | None = Field(description="price minus previous_close.")
    change_pct: float | None = Field(description="Change in percent: 0.66 means 0.66 %, not 66 %.")
    history: list[ClosePoint] = Field(description=f"Up to {HISTORY_SESSIONS} raw closes, oldest first.")


class SectorQuote(Quote):
    """A sector ETF's quote plus its largest stocks: one row of the heat grid."""

    stocks: list[Quote] = Field(
        description="The sector's largest stocks, in watchlist order. "
        "Their name is the ticker until the watchlist holds company names."
    )


class MarketSession(_Model):
    """The US equity market's regular session, from the broker's market clock."""

    is_open: bool = Field(description="Whether the regular session is open now.")
    next_open: datetime = Field(description="Next regular open (UTC).")
    next_close: datetime = Field(
        description="Next regular close (UTC). While open, today's close: earlier on half days."
    )
    opened_at: datetime | None = Field(
        description="When the current session opened (UTC). null while closed."
    )
    as_of: datetime = Field(description="The market clock's own time when it was read (UTC).")


class MarketOverview(_Model):
    generated_at: datetime = Field(description="When the server assembled this response (UTC).")
    as_of: datetime | None = Field(
        description="Newest trade time among the quotes (UTC). null if there is no live data."
    )
    session: MarketSession | None = Field(
        description="The market session. null if the market clock could not be read (see notes)."
    )
    data_source: str
    notes: list[str] = Field(description="Human-readable reasons why something is missing or degraded. Empty when all is well.")
    indices: list[Quote]
    sectors: list[SectorQuote]


# ---------------------------------------------------------------- providers around the real one


class NoClock:
    """A market clock that can never be read: used when there are no Alpaca keys."""

    def get_session(self):
        raise MarketClockError("no Alpaca keys, so no market clock")


class NoLiveData:
    """A provider with no live data: every symbol is missing.

    Used when there are no Alpaca keys, so the API still starts and serves stored closes.
    """

    def get_snapshots(self, symbols: Sequence[str]) -> SnapshotResult:
        return SnapshotResult({}, tuple(dict.fromkeys(symbols)))

    def get_daily_bars(self, symbols, start, end=None, adjustment="all") -> DailyBarsResult:
        return DailyBarsResult({}, tuple(dict.fromkeys(symbols)))


class CachedSnapshots:
    """A `MarketDataProvider` that remembers snapshot results for `ttl_seconds`.

    - The key is the set of symbols (order ignored).
    - A result younger than the TTL is returned; exactly the TTL counts as expired.
    - A failed call raises and is not remembered, so the next request retries.
    - One lock covers check-and-fetch. Endpoints run in a thread pool; without
      the lock, simultaneous requests would each call Alpaca. With it, the
      later ones wait and reuse the first one's result. (One slow call also makes
      calls for other symbol sets wait: fine while the overview is the only user.)
    - Daily bars are not cached; they pass through.
    """

    def __init__(
        self,
        inner: MarketDataProvider,
        ttl_seconds: float = SNAPSHOT_TTL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._inner = inner
        self._ttl = ttl_seconds
        self._clock = clock  # injectable so tests move time without sleeping
        self._entries: dict[tuple[str, ...], tuple[float, SnapshotResult]] = {}
        self._lock = threading.Lock()

    def get_snapshots(self, symbols: Sequence[str]) -> SnapshotResult:
        key = tuple(sorted(set(symbols)))
        with self._lock:
            now = self._clock()
            entry = self._entries.get(key)
            if entry is not None and now - entry[0] < self._ttl:
                return entry[1]
            result = self._inner.get_snapshots(symbols)  # may raise: then nothing is stored
            # Forget expired entries, so the dict can't grow without bound.
            self._entries = {k: v for k, v in self._entries.items() if now - v[0] < self._ttl}
            self._entries[key] = (now, result)
            return result

    def get_daily_bars(self, symbols, start, end=None, adjustment="all") -> DailyBarsResult:
        return self._inner.get_daily_bars(symbols, start, end, adjustment)


# ---------------------------------------------------------------- assembly


def _round(value: float | None) -> float | None:
    return None if value is None else round(value, 4)


def build_overview(
    watchlist: Watchlist,
    provider: MarketDataProvider,
    store: DailyBarStore | None,
    now: datetime,
    *,
    clock: MarketClock,
) -> MarketOverview:
    """Assemble the overview. `store=None` means the database could not be opened."""
    symbols = [index.etf for index in watchlist.indices]
    for sector in watchlist.sectors:
        symbols += [sector.etf, *sector.stocks]
    symbols = list(dict.fromkeys(symbols))  # the watchlist forbids duplicates; stay safe

    try:
        snapshots = provider.get_snapshots(symbols)
    except MarketDataError as err:
        # A configuration problem (for example wrong keys). Keep the dashboard
        # useful with stored closes, and keep the loud signal in the log.
        log.warning("Live prices unavailable: %s", err)
        snapshots = SnapshotResult({}, tuple(symbols))

    try:
        reading = clock.get_session()
        session = MarketSession(
            is_open=reading.is_open, next_open=reading.next_open, next_close=reading.next_close,
            opened_at=reading.opened_at, as_of=reading.as_of,
        )
    except MarketClockError as err:
        # Unknown, not guessed: the dashboard then shows neutral text, never "Delayed".
        log.warning("Market session unknown: %s", err)
        session = None

    history_start = (now - timedelta(days=HISTORY_LOOKBACK_DAYS)).date()
    histories: dict[str, list[ClosePoint]] = {}
    for symbol in symbols:
        bars = store.read(symbol, start=history_start, adjustment="raw") if store else []
        histories[symbol] = [ClosePoint(date=b.date, close=b.close) for b in bars[-HISTORY_SESSIONS:]]

    def quote(symbol: str, name: str) -> Quote:
        history = histories[symbol]
        snapshot = snapshots.data.get(symbol)
        if snapshot is not None:
            price, source, price_time = snapshot.price, "live", snapshot.as_of
            previous, change, change_pct = snapshot.previous_close, snapshot.change, snapshot.change_pct
        elif history:
            price, source, price_time = history[-1].close, "last_close", None
            previous = history[-2].close if len(history) >= 2 else None
            change = price - previous if previous is not None else None
            change_pct = (price / previous - 1) * 100 if previous else None
        else:
            price = source = price_time = previous = change = change_pct = None
        return Quote(
            symbol=symbol, name=name, price=price, price_source=source, price_time=price_time,
            previous_close=previous, change=_round(change), change_pct=_round(change_pct),
            history=history,
        )

    indices = [quote(index.etf, index.name) for index in watchlist.indices]
    sectors = [
        SectorQuote(
            **quote(sector.etf, sector.name).model_dump(),
            stocks=[quote(stock, stock) for stock in sector.stocks],
        )
        for sector in watchlist.sectors
    ]
    everything = indices + sectors + [stock for sector in sectors for stock in sector.stocks]

    notes: list[str] = []
    if not snapshots.data:
        notes.append("Live prices unavailable: showing the last stored close.")
    if store is None:
        notes.append("Stored history unavailable (the database is missing or busy).")
    else:
        no_history = [q.symbol for q in everything if not q.history]
        if no_history:
            notes.append(f"No stored history for: {', '.join(no_history)}.")
    no_price = [q.symbol for q in everything if q.price is None]
    if no_price:
        notes.append(f"No price for: {', '.join(no_price)}.")
    if session is None:
        notes.append("Market session unknown: the market clock could not be read.")

    trade_times = [q.price_time for q in everything if q.price_time is not None]
    return MarketOverview(
        generated_at=now,
        as_of=max(trade_times) if trade_times else None,
        session=session,
        data_source=DATA_SOURCE,
        notes=notes,
        indices=indices,
        sectors=sectors,
    )
