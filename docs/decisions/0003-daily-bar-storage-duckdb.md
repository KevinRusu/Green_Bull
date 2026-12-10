# 0003. Daily bar storage: a local DuckDB file holding raw and adjusted bars

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 6 stores the daily bars from `MarketDataProvider` (ADR 0002) so they can be read back. Re-running a fetch must be safe (no duplicates). Requirements and facts:

- **Size:** 76 symbols × about 2,700 sessions since 2016 × 2 series ≈ 400k rows. Small.
- **Main later use:** volatility research (returns, realized volatility, HAR, rolling windows), which means scanning many rows.
- **Licensing (ARCHITECTURE.md §5):** Alpaca data is personal use only, so this database never backs the public site. The data is private and single-user.
- **Coming later:** an API (step 7) and a scheduled job will both use the data.
- **DuckDB 2.0 docs, concurrency page (read 2026-12-10):**
  - *"one process can both read and write to the database"*
  - In read-only mode *"multiple processes can read … but no processes can write"*
  - Threads inside the one writer process can write concurrently (MVCC).
- **DuckDB 2.0 docs, INSERT page:** with the same key twice in one INSERT … ON CONFLICT, *"the row that wins is not guaranteed to be the last one."*
- **Adjusted prices change after the fact:** a new dividend or split restates every adjusted price before the ex-date, back to the start of the series (ADR 0002).
- **Measured on this machine:** upserting through DuckDB's `executemany` took 34 s for 20k rows. One statement fed column lists through `unnest` took 1.7 s for 205k rows.

## Options considered

**Database**

| Option | Pros | Cons |
|---|---|---|
| DuckDB (single file) | Columnar and fast for time-series analytics; no server; zero setup; good to learn for quant work | One read-write process per file |
| SQLite | Built into Python; WAL mode gives many readers and one writer across processes | Row storage, slower for long analytic scans |
| Postgres / TimescaleDB (Docker; Neon or Supabase later) | A real server; best concurrency; standard for web apps | Docker or a cloud account, migrations and a secret, for 400k private rows |

**Adjusted prices**

| Option | Pros | Cons |
|---|---|---|
| Adjusted only, re-fetched | Simplest | Loses the prices that actually traded; history changes silently |
| Raw and adjusted; raw incremental, adjusted refreshed in full | Raw is the permanent record; adjusted is always correct; `raw/adj` gives the adjustment factor | Twice the rows and calls (both small) |
| Raw only, adjusted on read from the corporate-actions API | One source of truth | Another endpoint plus adjustment maths that are easy to get subtly wrong |

**Access layer:** raw SQL with bound parameters, SQLAlchemy Core with `duckdb_engine`, or an ORM.

## Decision

- **DuckDB**, one file at `DATABASE_PATH` (default `data/green_bull.duckdb`, git-ignored).
- **One table, `daily_bars`**, keyed by `(symbol, date, adjustment)`, holding both `raw` and `all` (adjusted) bars. Prices are `DOUBLE`.
- **Writes are upserts** (`INSERT … ON CONFLICT DO UPDATE`): one statement per batch, with column lists unpacked by `unnest`. Duplicate keys are removed in Python first; the last one wins.
- **Sync rules** (`bar_sync.py`):
  - **raw** is incremental from the newest stored day minus 7 days of overlap;
  - **adjusted** is re-fetched over the whole stored range every run.
  - Requests go one calendar year at a time, with a 1.5 s pause between calls (well under 200 calls/min).
- **Raw SQL** with `?` parameters, only in `bar_store.py`. No ORM.

## Consequences

- **Volatility research** gets correct adjusted returns. A split doesn't appear as a fake −75% return. Raw prices stay available for backtest fills, checks against Bloomberg and point-in-time studies. Range estimators (Parkinson, Garman-Klass) give the same answer on either series.
- **Every run refreshes all adjusted history:** about 22 calls (≈ 35 s with pauses). This grows with symbols and years. Later upgrade: compare the overlap days, and refresh only symbols whose adjusted values changed.
- **Concurrency limit:**
  - Only one process may have the file open for writing.
  - When the API and a scheduled job arrive, the scheduler runs **inside** the FastAPI process (for example APScheduler), or we move to Postgres.
  - Because all SQL lives in `bar_store.py`, that move touches one file.
  - Today, close the backfill script before starting anything else that opens the database.
- **`source` is not part of the key.** When a second provider (IBKR) writes bars, decide whether sources sit side by side (add `source` to the key) or one overwrites the other.
- **Rows that disappear upstream aren't deleted:** a day Alpaca later drops stays stored. This is rare for daily bars; we'd handle it if it shows up.
