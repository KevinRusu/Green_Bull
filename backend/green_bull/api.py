"""The HTTP API (FastAPI): one read-only endpoint so far, `GET /api/market/overview`
(prices plus the market session).

Run it locally, loopback only (never 0.0.0.0):

    cd backend
    uv run uvicorn green_bull.api:create_app --factory --host 127.0.0.1 --port 8000

Data licensing (ARCHITECTURE.md section 5): the prices are Alpaca data, for
personal use on this machine. This API must never be exposed to the internet or
feed a public site. Two guards back that up: the documented `--host 127.0.0.1`,
and a host check that rejects requests whose `Host` header is not local.

Structure: `create_app()` builds the app once (settings, watchlist, provider).
The endpoint gets what it needs through `Depends(...)` functions, so tests swap
a fake provider, clock or database in with `app.dependency_overrides`.

The endpoint is a plain `def`, not `async def`: alpaca-py and DuckDB both block,
and FastAPI runs plain `def` endpoints in a thread pool (ADR 0001).
"""

import logging
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime
from typing import Annotated

import duckdb
from fastapi import APIRouter, Depends, FastAPI, Request
from starlette.middleware.trustedhost import TrustedHostMiddleware

from green_bull.bar_store import DailyBarStore
from green_bull.credentials import MissingSettingError
from green_bull.market_clock import AlpacaMarketClock, CachedClock, MarketClock
from green_bull.market_data import AlpacaMarketData, MarketDataProvider
from green_bull.overview import (
    CachedSnapshots,
    MarketOverview,
    NoClock,
    NoLiveData,
    build_overview,
)
from green_bull.settings import Settings
from green_bull.watchlist import Watchlist, load_watchlist

log = logging.getLogger(__name__)

LOCAL_HOSTS = ("127.0.0.1", "localhost")

DESCRIPTION = (
    "Local API for the Green Bull dashboard.\n\n"
    "**Licensing:** prices come from Alpaca and are for personal use on this machine only "
    "(ARCHITECTURE.md section 5). Do not expose this API publicly or publish its responses."
)

# ---------------------------------------------------------------- dependencies


def get_watchlist(request: Request) -> Watchlist:
    return request.app.state.watchlist


def get_provider(request: Request) -> MarketDataProvider:
    return request.app.state.provider


def get_clock(request: Request) -> MarketClock:
    return request.app.state.clock


def get_now() -> datetime:
    return datetime.now(UTC)


def get_store(request: Request) -> Iterator[DailyBarStore | None]:
    """Open the bar store read-only for one request, and close it afterwards.

    A short-lived read-only connection leaves the file free between requests,
    so the backfill script can run while the API is up. If the file can't be
    opened (missing, or the backfill holds it), yield None: the overview then
    serves live prices without history instead of failing.
    """
    path = request.app.state.settings.database_path
    try:
        store = DailyBarStore(path, read_only=True)
    except duckdb.Error as err:
        log.warning("Cannot open the bar store read-only, serving without history: %s", err)
        yield None
        return
    try:
        yield store
    finally:
        store.close()


# ---------------------------------------------------------------- routes

router = APIRouter(prefix="/api/market", tags=["market"])


@router.get("/overview", response_model=MarketOverview, summary="Indices, sectors and the market session")
def market_overview(
    watchlist: Annotated[Watchlist, Depends(get_watchlist)],
    provider: Annotated[MarketDataProvider, Depends(get_provider)],
    clock: Annotated[MarketClock, Depends(get_clock)],
    store: Annotated[DailyBarStore | None, Depends(get_store)],
    now: Annotated[datetime, Depends(get_now)],
) -> MarketOverview:
    """The 4 major index ETFs, the 11 sector ETFs and their largest stocks: latest price,
    change since the previous close, and a short history of closes; plus the market
    session (open or closed, next open and close). Missing values are `null`; `notes`
    says why. Live prices are cached for a few seconds and the session until it can
    change, so polling is cheap."""
    return build_overview(watchlist, provider, store, now, clock=clock)


# ---------------------------------------------------------------- the app factory


def _build_provider(settings: Settings) -> MarketDataProvider:
    try:
        return CachedSnapshots(AlpacaMarketData.from_settings(settings))
    except MissingSettingError as err:
        # Keep the API usable (stored closes) so the frontend can be built without keys.
        log.warning("Starting without live prices. %s", err)
        return NoLiveData()


def _build_clock(settings: Settings) -> MarketClock:
    try:
        return CachedClock(AlpacaMarketClock.from_settings(settings))
    except MissingSettingError:
        # Already logged by _build_provider; the overview says "session unknown".
        return NoClock()


def create_app(
    settings: Settings | None = None,
    allowed_hosts: Sequence[str] = LOCAL_HOSTS,
) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(title="Green Bull API", version="0.1.0", description=DESCRIPTION)
    # Not authentication: rejects requests whose Host header isn't local (400).
    # That blocks accidental exposure behind a tunnel or proxy, and DNS rebinding.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(allowed_hosts))
    app.state.settings = settings
    app.state.watchlist = load_watchlist()
    app.state.provider = _build_provider(settings)
    app.state.clock = _build_clock(settings)
    app.include_router(router)
    return app
