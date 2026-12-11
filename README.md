# 🐂 Green Bull

A personal markets workstation: a daily and weekly dashboard of financial and economic news, events and prices, growing into volatility forecasting and algorithmic paper trading.

> **Status:** early stage. The backend (settings, watchlist, market data service, local storage for daily bars, the first API endpoint), the dashboard layout and the frontend shell, which polls the API and shows how fresh the prices are, the indices panel, the sector heat grid and the market session (open / closed, "Delayed") are done; news is next. See the roadmap in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Planned features

| Tab | What it does | Status |
|---|---|---|
| **Dashboard** | Major indices, the 11 GICS sectors with their largest stocks, a global context panel, curated news, and an economic and earnings calendar | 🔜 Next |
| **Forecasting** | Volatility forecasts (1 day, 1 week, 1 month): GARCH, HAR-RV, ML and time-series foundation models, plus news and event features | Planned |
| **Trading** | A daily strategy on a **paper** account, with track-record results published every day | Planned |

## Tech stack (planned)

- **Frontend:** Next.js, React, TypeScript, Tailwind CSS, TradingView Lightweight Charts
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

Frontend (Next.js, managed with [pnpm](https://pnpm.io)). It needs Node.js 26; pnpm refuses to install on another version:

```bash
npm install -g pnpm                     # once per machine
cd frontend
pnpm install                            # dependency install scripts stay off (see pnpm-workspace.yaml)
pnpm dev                                # http://127.0.0.1:3000, local only (never 0.0.0.0)
pnpm test                               # unit tests (Vitest)
pnpm lint && pnpm typecheck && pnpm format:check
```

The dashboard calls `/api/...` on its own server, and Next.js forwards those requests to the API at `http://127.0.0.1:8000` (set `API_ORIGIN` to change it). Run the API (above) and `pnpm dev` side by side. It polls every 15 s; the top line shows how fresh the prices are and a "⚠ N data notes" button when the API reports problems; the footer names the data source. With the API stopped, the top line says "⚠ API unreachable".

The TypeScript types for the API are generated from FastAPI's schema, never written by hand. After changing a response model in the backend, regenerate them with the API running, and commit the result:

```bash
cd frontend
pnpm api:types                          # writes src/lib/api/schema.d.ts from http://127.0.0.1:8000/openapi.json
```

Browser tests (Playwright) build the app and check the layout (no page scroll at 1440×790, every panel where the layout array puts it, one column below 1200 px) the status line (freshness, data notes, API unreachable) and the indices panel (tile texts and colours, sparklines, missing data, fit at 1200 px). They never call the real API: every `/api/` request is answered in the browser with invented data from `frontend/e2e/fixtures/`, and the test build points the proxy at a closed port. They save screenshots to `frontend/test-results/` (git-ignored); these show only invented data. Never publish a screenshot of the app running against the real API (see ARCHITECTURE.md §5).

```bash
cd frontend
pnpm exec playwright install chromium   # once per machine
pnpm test:e2e
```

## Disclaimer

For education and personal use only. Paper trading, **not investment advice**. Market data is subject to each provider's license and is not redistributed by this project.
