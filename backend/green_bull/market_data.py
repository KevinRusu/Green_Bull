"""Market data: one provider-neutral interface plus the Alpaca implementation.

`MarketDataProvider` is what the rest of the app depends on. `AlpacaMarketData`
is the phase 1 implementation; IBKR, delayed and replay providers come later
(ARCHITECTURE.md section 5). No Alpaca type crosses the interface.

Nothing here stores data: callers decide what to keep (data licensing, section 5).
"""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Literal, Protocol
from zoneinfo import ZoneInfo

from alpaca.common.exceptions import APIError
from alpaca.data.enums import Adjustment as AlpacaAdjustment
from alpaca.data.enums import DataFeed
from alpaca.data.historical import StockHistoricalDataClient
from alpaca.data.models import Bar as AlpacaBar
from alpaca.data.models import Snapshot as AlpacaSnapshot
from alpaca.data.requests import StockBarsRequest, StockSnapshotRequest
from alpaca.data.timeframe import TimeFrame

from green_bull.credentials import require_alpaca_keys
from green_bull.settings import Settings

log = logging.getLogger(__name__)

# US equity trading days are New York calendar days.
NEW_YORK = ZoneInfo("America/New_York")

# Symbols per API call. Alpaca documents no maximum; 50 keeps URLs short and
# limits how many symbols one failed call can lose (76 symbols = 2 calls).
MAX_SYMBOLS_PER_REQUEST = 50

# Free plan: real-time snapshots come from IEX only. Historical SIP (all US
# exchanges) is allowed except the latest 15 minutes, so completed daily bars
# use SIP: full-market volume and true highs and lows.
SNAPSHOT_FEED = DataFeed.IEX
BARS_FEED = DataFeed.SIP

# "raw": prices as traded. "split": adjusted for splits. "all": splits and
# dividends, which is what return and volatility maths needs.
Adjustment = Literal["raw", "split", "all"]
_ALPACA_ADJUSTMENT = {
    "raw": AlpacaAdjustment.RAW,
    "split": AlpacaAdjustment.SPLIT,
    "all": AlpacaAdjustment.ALL,
}

# These mean the keys or the plan are wrong: every request would fail, so stop.
_AUTH_STATUSES = {401, 403}


# ---------------------------------------------------------------- our types


@dataclass(frozen=True, slots=True)
class Snapshot:
    """The latest price of one symbol, and the previous session's close."""

    symbol: str
    price: float
    as_of: datetime  # time of the latest trade, timezone-aware (UTC)
    previous_close: float | None

    @property
    def change(self) -> float | None:
        if self.previous_close is None:
            return None
        return self.price - self.previous_close

    @property
    def change_pct(self) -> float | None:
        if not self.previous_close:  # None or 0
            return None
        return (self.price / self.previous_close - 1) * 100


@dataclass(frozen=True, slots=True)
class DailyBar:
    """One completed trading session (open, high, low, close, volume)."""

    symbol: str
    date: date  # the New York trading day
    open: float
    high: float
    low: float
    close: float
    volume: float
    vwap: float | None


@dataclass(frozen=True, slots=True)
class SnapshotResult:
    data: dict[str, Snapshot]
    missing: tuple[str, ...]  # requested, but no usable data came back


@dataclass(frozen=True, slots=True)
class DailyBarsResult:
    data: dict[str, list[DailyBar]]  # oldest bar first
    missing: tuple[str, ...]


class MarketDataError(Exception):
    """The provider refused us outright (for example bad keys). Never contains key values."""


# ---------------------------------------------------------------- the interface


class MarketDataProvider(Protocol):
    """Anything with these two methods is a market data provider."""

    def get_snapshots(self, symbols: Sequence[str]) -> SnapshotResult: ...

    def get_daily_bars(
        self,
        symbols: Sequence[str],
        start: date,
        end: date | None = None,
        adjustment: Adjustment = "all",
    ) -> DailyBarsResult: ...


# ---------------------------------------------------------------- helpers


def chunked(items: Sequence[str], size: int) -> list[list[str]]:
    """Split `items` into lists of at most `size`, keeping order."""
    if size < 1:
        raise ValueError("size must be at least 1")
    return [list(items[i : i + size]) for i in range(0, len(items), size)]


def _unique(symbols: Sequence[str]) -> list[str]:
    """Drop duplicates, keeping the first occurrence's position."""
    return list(dict.fromkeys(symbols))


def _new_york_date(moment: datetime) -> date:
    return moment.astimezone(NEW_YORK).date()


def _today_in_new_york() -> date:
    return datetime.now(NEW_YORK).date()


class _AlpacaDataClient(Protocol):
    """The two alpaca-py methods we use. Tests pass a fake with the same methods."""

    def get_stock_snapshot(self, request_params: StockSnapshotRequest): ...

    def get_stock_bars(self, request_params: StockBarsRequest): ...


# ---------------------------------------------------------------- Alpaca


class AlpacaMarketData:
    """`MarketDataProvider` backed by Alpaca's market data API (alpaca-py).

    Failure rules: a 401/403 raises MarketDataError (a configuration problem,
    so fail loudly). Any other API error loses only that batch: its symbols
    go into `missing` and the other batches carry on. alpaca-py itself already
    retries 429 and 504 responses.
    """

    def __init__(
        self,
        client: _AlpacaDataClient,
        today: Callable[[], date] = _today_in_new_york,
    ) -> None:
        self._client = client
        self.today = today  # injectable so tests control "yesterday"

    @classmethod
    def from_settings(cls, settings: Settings) -> "AlpacaMarketData":
        key, secret = require_alpaca_keys(settings)
        return cls(StockHistoricalDataClient(key, secret))

    # -------- snapshots

    def get_snapshots(self, symbols: Sequence[str]) -> SnapshotResult:
        wanted = _unique(symbols)
        data: dict[str, Snapshot] = {}
        for batch in chunked(wanted, MAX_SYMBOLS_PER_REQUEST):
            request = StockSnapshotRequest(symbol_or_symbols=batch, feed=SNAPSHOT_FEED)
            response = self._call(self._client.get_stock_snapshot, request, batch)
            for symbol, raw in (response or {}).items():
                snapshot = _to_snapshot(raw)
                if snapshot is not None:
                    data[symbol] = snapshot
        return SnapshotResult(data, tuple(s for s in wanted if s not in data))

    # -------- daily bars

    def get_daily_bars(
        self,
        symbols: Sequence[str],
        start: date,
        end: date | None = None,
        adjustment: Adjustment = "all",
    ) -> DailyBarsResult:
        """Completed daily bars from `start` to `end` (inclusive; default yesterday).

        Bounded by the date range, never by Alpaca's `limit`: that limit counts
        bars across all symbols together, so it would silently cut symbols off.
        """
        end = end or self.today() - timedelta(days=1)
        if start > end:
            raise ValueError(f"start {start} is after end {end}")

        wanted = _unique(symbols)
        data: dict[str, list[DailyBar]] = {}
        for batch in chunked(wanted, MAX_SYMBOLS_PER_REQUEST):
            request = StockBarsRequest(
                symbol_or_symbols=batch,
                timeframe=TimeFrame.Day,
                # Timezone-aware New York times; alpaca-py converts them to UTC.
                start=datetime.combine(start, time.min, tzinfo=NEW_YORK),
                end=datetime.combine(end, time(23, 59, 59), tzinfo=NEW_YORK),
                adjustment=_ALPACA_ADJUSTMENT[adjustment],
                feed=BARS_FEED,
            )
            response = self._call(self._client.get_stock_bars, request, batch)
            if response is None:
                continue
            for symbol, bars in response.data.items():
                if bars:
                    data[symbol] = [_to_daily_bar(bar) for bar in bars]
        return DailyBarsResult(data, tuple(s for s in wanted if s not in data))

    # -------- error handling

    def _call(self, method, request, batch: list[str]):
        """Run one API call. Return None if this batch failed (logged), raise on auth errors."""
        try:
            return method(request)
        except APIError as err:
            # Only the status code: the error's request object carries the keys.
            status = err.status_code
            if status in _AUTH_STATUSES:
                raise MarketDataError(
                    f"Alpaca refused the request (HTTP {status}). "
                    "Check ALPACA_API_KEY / ALPACA_SECRET_KEY and that they are paper keys."
                ) from None
            log.warning("Alpaca request failed (HTTP %s) for %d symbols", status, len(batch))
            return None


# ---------------------------------------------------------------- mapping


def _to_snapshot(raw: AlpacaSnapshot) -> Snapshot | None:
    trade = raw.latest_trade
    if trade is None:
        return None
    return Snapshot(
        symbol=raw.symbol,
        price=trade.price,
        as_of=trade.timestamp,
        previous_close=_previous_close(raw, _new_york_date(trade.timestamp)),
    )


def _previous_close(raw: AlpacaSnapshot, trade_day: date) -> float | None:
    """Close of the newest session *before* the latest trade's day.

    During or after a session, Alpaca's daily bar is today's, so we want the
    previous daily bar. Before the open, the daily bar is still yesterday's
    completed session, and that is the previous close.
    """
    for bar in (raw.daily_bar, raw.previous_daily_bar):  # newest first
        if bar is not None and _new_york_date(bar.timestamp) < trade_day:
            return bar.close
    return None


def _to_daily_bar(bar: AlpacaBar) -> DailyBar:
    return DailyBar(
        symbol=bar.symbol,
        date=_new_york_date(bar.timestamp),
        open=bar.open,
        high=bar.high,
        low=bar.low,
        close=bar.close,
        volume=bar.volume,
        vwap=bar.vwap,
    )
