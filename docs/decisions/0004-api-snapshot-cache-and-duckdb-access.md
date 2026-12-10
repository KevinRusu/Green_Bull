# 0004. API: 10-second snapshot cache, per-request read-only DuckDB access, degrade instead of fail

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 7 adds `GET /api/market/overview` (indices and sector ETFs: latest price, change, recent closes). Facts that force choices:

- The dashboard polls every 15–30 s (ARCHITECTURE.md §2). Alpaca's free plan allows 200 calls/min (ADR 0002). One overview needs one snapshot call (15 symbols, batches of 50).
- alpaca-py (`requests`) and DuckDB both block. FastAPI runs plain `def` endpoints in a thread pool (ADR 0001), so requests run in parallel threads.
- DuckDB allows one read-write process per file (ADR 0003). The backfill script is a separate process and must stay runnable while the API is up.
- **Measured 2026-12-10 (duckdb 2.0.1):** opening a file read-write and then read-only in the *same process* raises `ConnectionException: Can't open a connection to same database file with a different configuration`. The reverse order fails the same way.
- Alpaca data is personal use only and must not be shown publicly (ARCHITECTURE.md §5).

## Options considered

**Snapshot caching**

| Option | Pros | Cons |
|---|---|---|
| No cache | Simplest | Every tab, refresh and dev reload calls Alpaca |
| **In-memory TTL cache, 10 s, with a lock** | Shorter than the poll interval, so each poll is fresh; many clients share one call; at most 6 calls/min | A little code; data up to 10 s old |
| TTL 30–60 s | Fewer calls | A poll can return the previous poll's data |
| Redis or another shared cache | Survives restarts, shared across processes | A new service for a single local process |

**DuckDB access from the API**

| Option | Pros | Cons |
|---|---|---|
| One long-lived read-write connection | Simplest, fastest | Blocks the backfill script for as long as the API runs |
| One long-lived read-only connection | The API cannot write | Still blocks a writer in another process |
| **Per-request, short-lived, read-only connection** | The file is free between requests, so the backfill runs while the API is up; the API cannot write | Opens the file on every request (a few ms); needs a `read_only` flag on `DailyBarStore` |
| History cached in memory | Almost no file opens | Stale after a backfill; extra state |

**When data is missing** (no keys, Alpaca error, database missing or busy): fail with a 5xx, or serve what we have with a note.

## Decision

- **`CachedSnapshots`** decorates any `MarketDataProvider`: 10 s TTL (`SNAPSHOT_TTL_SECONDS`), keyed by the set of symbols, one lock around check-and-fetch so simultaneous requests share one call, failures are never cached, daily bars pass through. The clock is injected for tests.
- **A short-lived read-only `DailyBarStore` per request**, opened by a FastAPI dependency and closed afterwards. If it cannot be opened, the overview is served without history.
- **Degrade, don't fail.** No keys: `NoLiveData` serves stored closes. `MarketDataError` at request time (for example 401): logged as a warning, handled like "no live data". Every response lists what is missing in `notes`.
- **Plain `def` endpoint**, an app factory (`create_app`) and `Depends` functions, so tests swap in a fake provider, clock and database with `dependency_overrides`. Run with `uvicorn --factory`, so importing the module has no side effects.
- **Pydantic response models** (the public shape, with `null` for missing values and an always-present `data_source` field). The provider's frozen dataclasses (ADR 0002) stay internal.
- **Licensing guards:** the documented run command binds `127.0.0.1`; `TrustedHostMiddleware` rejects requests whose `Host` header isn't local (not authentication: it blocks accidental exposure behind a tunnel and DNS rebinding); no CORS yet; `data_source` and the `/docs` description say "personal use only".

## Consequences

- At most 6 Alpaca snapshot calls a minute however many clients poll. Prices can be up to 10 s old plus IEX latency; each quote's `price_time` shows how fresh it really is.
- The backfill can run while the API is up. A request that arrives while the backfill holds the write lock gets live prices and no history (with a note); a backfill that starts mid-request fails to open and is re-run.
- **This contradicts a future scheduler inside the API process** (the plan in ADR 0003): one process cannot hold a read-write and a read-only connection to the same file. When that arrives, the API must use the scheduler's single read-write store, or we move to Postgres. All SQL is still in `bar_store.py`.
- A wrong or expired key produces a note and a log warning, not a 500. Each poll still makes one failing Alpaca call; a negative cache can be added if that matters.
- The host guard needs updating when we reach the API through Tailscale (add the host name to `allowed_hosts`).
- Not covered here: market-open status (needs the holiday calendar from the calendar step), CORS (step 8), serving stale snapshots during an Alpaca outage.
- Test tooling: Starlette 1.10's `TestClient` prefers `httpx2` and warns when it only finds `httpx`, so the dev dependency is `httpx2`.
