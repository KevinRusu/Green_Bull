# 🐂 Green Bull

A personal markets workstation: a daily and weekly dashboard of financial and economic news, events and prices, growing into volatility forecasting and algorithmic paper trading.

> **Status:** early stage. The backend skeleton, settings, the starting watchlist, the market data service and local storage for daily bars and the first API endpoint are done; the dashboard layout session and the frontend are next. See the roadmap in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Planned features

| Tab | What it does | Status |
|---|---|---|
| **Dashboard** | Major indices, the 11 GICS sectors with their largest stocks, a global context panel, curated news, and an economic and earnings calendar | 🔜 Next |
| **Forecasting** | Volatility forecasts (1 day, 1 week, 1 month): GARCH, HAR-RV, ML and time-series foundation models, plus news and event features | Planned |
| **Trading** | A daily strategy on a **paper** account, with track-record results published every day | Planned |

## Tech stack (planned)

- **Frontend:** Next.js, React, TypeScript, TradingView Lightweight Charts
- **Backend and data:** Python, FastAPI, DuckDB (Postgres later if needed)
- **ML / MLOps:** statsmodels, arch, scikit-learn, MLflow, FinBERT, Claude API
- **Data:** Alpaca (prices, news), FRED, Finnhub, SEC/Fed/BLS feeds; IBKR for live data later
- **Later:** Rust for a fast backtesting engine

## Docs

- [Architecture and decision log](docs/ARCHITECTURE.md)
- [Research: news sources](docs/research/news-sources.md)
- [Decision records](docs/decisions/): why we chose each tool
- [Devlog](docs/devlog/): what we did each build day

## Setup

```bash
cp .env.example .env   # then add your own API keys (never commit .env)
```

## Development setup

A [gitleaks](https://github.com/gitleaks/gitleaks) secret scan runs before every commit and blocks it if it finds an API key, token or password.

```bash
uv tool install pre-commit   # install the pre-commit tool (once per machine)
pre-commit install           # activate the git hook (once per clone)
pre-commit run --all-files   # optional: scan the whole repo now
```

The first run downloads and builds gitleaks into pre-commit's cache (about a minute); later runs are fast.

Backend (Python, managed with [uv](https://docs.astral.sh/uv/)):

```bash
cd backend
uv sync        # create the virtual environment and install dependencies
uv run pytest  # run the tests
```

Check your Alpaca **paper** keys (put them in `.env` first). This prints SPY's latest price from the free IEX feed, or says which key is missing:

```bash
cd backend
uv run python -m scripts.check_alpaca
```

Store daily bars for the whole watchlist in a local DuckDB file (`data/green_bull.duckdb`, git-ignored; never commit it, because Alpaca data is for personal use only). The first run backfills from 2016 and takes about a minute; later runs only add new days and refresh the dividend- and split-adjusted history:

```bash
cd backend
uv run python -m scripts.backfill_daily_bars                  # or: --start 2020-01-01
```

Run the API locally. It serves Alpaca prices, which are for personal use only, so it must listen on `127.0.0.1` only (never `0.0.0.0`), and you must not publish its responses or screenshots of them. `/docs` shows only the schema, no data:

```bash
cd backend
uv run uvicorn green_bull.api:create_app --factory --host 127.0.0.1 --port 8000
curl -s http://127.0.0.1:8000/api/market/overview | python3 -m json.tool | head -40
open http://127.0.0.1:8000/docs      # generated reference, with "Try it out"
```

With Alpaca keys in `.env` and a backfilled database you get live prices plus 30 closes per symbol. Without keys, or without a database, the API still starts and the `notes` field says what is missing. The API reads the database read-only for a few milliseconds per request, so the backfill script can run while it is up.

## Disclaimer

For education and personal use only. Paper trading, **not investment advice**. Market data is subject to each provider's license and is not redistributed by this project.
