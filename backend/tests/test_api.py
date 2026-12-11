"""Tests for the HTTP layer: the app factory, its dependencies and `GET /api/market/overview`.

No keys, no network. `TestClient` calls the app in-process. Fakes replace the
provider, the clock and the database through FastAPI's `dependency_overrides`.
"""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from green_bull.api import create_app, get_clock, get_now, get_provider
from green_bull.bar_store import DailyBarStore
from green_bull.market_clock import CachedClock, MarketSession
from green_bull.market_data import DailyBar, DailyBarsResult, Snapshot, SnapshotResult
from green_bull.overview import CachedSnapshots, MarketOverview, NoClock, NoLiveData
from green_bull.watchlist import load_watchlist

NOW = datetime(2026, 12, 10, 15, 30, 12, tzinfo=UTC)
TRADE_TIME = datetime(2026, 12, 10, 15, 30, 9, tzinfo=UTC)
URL = "/api/market/overview"

# Invented: Thursday 10 Dec 2026, market open since 09:30 New York (14:30 UTC).
OPEN_SESSION = MarketSession(
    is_open=True,
    next_open=datetime(2026, 12, 11, 14, 30, tzinfo=UTC),
    next_close=datetime(2026, 12, 10, 21, 0, tzinfo=UTC),
    opened_at=datetime(2026, 12, 10, 14, 30, tzinfo=UTC),
    as_of=datetime(2026, 12, 10, 15, 30, 11, tzinfo=UTC),
)


class FakeClock:
    def get_session(self):
        return OPEN_SESSION


class FakeProvider:
    def __init__(self, symbols=()):
        self.data = {
            s: Snapshot(s, price=101.0, as_of=TRADE_TIME, previous_close=100.0) for s in symbols
        }

    def get_snapshots(self, symbols):
        data = {s: self.data[s] for s in symbols if s in self.data}
        return SnapshotResult(data, tuple(s for s in symbols if s not in data))

    def get_daily_bars(self, symbols, start, end=None, adjustment="all"):
        return DailyBarsResult({}, tuple(symbols))


def make_settings(tmp_path, key="", secret=""):
    # Explicit values and no .env file, so a developer's real keys can't leak into tests.
    return {
        "_env_file": None,
        "alpaca_api_key": SecretStr(key),
        "alpaca_secret_key": SecretStr(secret),
        "database_path": tmp_path / "bars.duckdb",
    }


@pytest.fixture
def settings(tmp_path):
    from green_bull.settings import Settings

    return Settings(**make_settings(tmp_path))


def store_some_bars(settings, symbols=("SPY", "XLK")):
    with DailyBarStore(settings.database_path) as store:
        for symbol in symbols:
            store.upsert(
                [DailyBar(symbol, date(2026, 12, d), 50.0, 50.0, 50.0, 50.0 + d, 1000.0, None)
                 for d in (7, 8, 9)],
                "raw",
            )


@pytest.fixture
def client(settings):
    app = create_app(settings)
    all_symbols = load_watchlist().tradable_symbols()
    app.dependency_overrides[get_provider] = lambda: FakeProvider(all_symbols)
    app.dependency_overrides[get_now] = lambda: NOW
    app.dependency_overrides[get_clock] = lambda: FakeClock()
    # base_url sets the Host header to 127.0.0.1, which the host guard allows.
    return TestClient(app, base_url="http://127.0.0.1")


# ---------------------------------------------------------------- the endpoint


def test_overview_returns_200_with_the_documented_shape(client, settings):
    store_some_bars(settings)

    response = client.get(URL)

    assert response.status_code == 200
    body = response.json()
    MarketOverview.model_validate(body)  # the JSON matches the public model
    assert len(body["indices"]) == 4
    assert len(body["sectors"]) == 11
    assert body["generated_at"] == "2026-12-10T15:30:12Z"
    assert body["as_of"] == "2026-12-10T15:30:09Z"
    spy = body["indices"][0]
    assert (spy["symbol"], spy["name"], spy["price_source"]) == ("SPY", "S&P 500", "live")
    assert spy["change_pct"] == 1.0
    assert [point["close"] for point in spy["history"]] == [57.0, 58.0, 59.0]
    assert date.fromisoformat(spy["history"][0]["date"]) == date(2026, 12, 7)
    assert body["session"] == {
        "is_open": True,
        "next_open": "2026-12-11T14:30:00Z",
        "next_close": "2026-12-10T21:00:00Z",
        "opened_at": "2026-12-10T14:30:00Z",
        "as_of": "2026-12-10T15:30:11Z",
    }


def test_missing_values_are_null_not_omitted(client, settings):
    # No stored bars for most symbols: history is [] but the keys are all there.
    store_some_bars(settings, symbols=("SPY",))

    xlk = client.get(URL).json()["sectors"][0]

    assert xlk["history"] == []
    assert "previous_close" in xlk and xlk["price_time"] is not None


def test_a_missing_database_still_gives_200_with_a_note(client):
    # Nothing was backfilled: the database file does not exist.
    body = client.get(URL).json()

    assert client.get(URL).status_code == 200
    assert body["indices"][0]["price"] == 101.0
    assert any("Stored history unavailable" in note for note in body["notes"])


def test_app_without_alpaca_keys_starts_and_serves_stored_closes(settings):
    store_some_bars(settings)
    app = create_app(settings)  # no provider override: the real wiring, with empty keys
    client = TestClient(app, base_url="http://127.0.0.1")

    body = client.get(URL).json()

    assert isinstance(app.state.provider, NoLiveData)
    assert isinstance(app.state.clock, NoClock)
    assert body["as_of"] is None
    assert body["session"] is None
    assert any("Market session unknown" in note for note in body["notes"])
    assert body["indices"][0]["price_source"] == "last_close"
    assert any("Live prices unavailable" in note for note in body["notes"])


def test_app_with_keys_wraps_alpaca_in_the_cache_without_calling_the_network(tmp_path):
    from green_bull.settings import Settings

    app = create_app(Settings(**make_settings(tmp_path, key="k", secret="s")))

    assert isinstance(app.state.provider, CachedSnapshots)
    assert isinstance(app.state.clock, CachedClock)


# ---------------------------------------------------------------- docs and guards


def test_openapi_schema_and_docs_page_describe_the_endpoint(client):
    schema = client.get("/openapi.json").json()

    assert URL in schema["paths"]
    assert "MarketOverview" in schema["components"]["schemas"]
    assert client.get("/docs").status_code == 200


def test_requests_for_other_host_names_are_rejected(client):
    response = client.get(URL, headers={"host": "evil.example.com"})

    assert response.status_code == 400
