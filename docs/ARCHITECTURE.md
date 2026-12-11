# Green Bull: Architecture (living document)

*Name: bullish on the market, and a nod to F1.*

> Status: **Draft v0.1** (2026-12-10). The decisions below were made in the first brainstorming session.
> Open questions are listed at the end and get resolved as we build.

## 1. Vision

A personal markets workstation that doubles as a portfolio project:

1. **Dashboard** (build first): the day's and week's most important market and economic information, news from trustworthy sources, a calendar of key events, major indices, and sectors with selected stocks.
2. **Forecasting** (later): forecast volatility and related measures (not price) with time-series and ML models, plus news and "buzz" features.
3. **Algorithmic trading** (later): a daily strategy running on an IBKR **paper** account, with publicly published results.
4. More tabs to be added later.

**Guiding principles**
- Build **one small vertical slice at a time**; it's a learning project, so step by step and file by file.
- Use each language only where it earns its place: Python (data, ML, trading), TypeScript (UI), Rust (later, only for real hot paths such as a backtester).
- Start at **$0/month**: free tiers, student offers and data we already have access to.

## 2. Build order

| Phase | Deliverable |
|---|---|
| 1 | MVP dashboard on **Alpaca** (history + snapshots every 15–30 s for all symbols), news, calendar |
| 2 | Live layer: **IBKR** stream for up to about 100 symbols plus live FX, pushed to the browser (private use only); Alpaca as fallback |
| 3 | Forecasting tab: research notebooks → models → MLOps (tracking, scheduled retraining) |
| 4 | Trading engine on a paper account (Alpaca or IBKR, decided then; possibly both behind one broker interface) + public results tab |
| 5+ | Replay mode for the public demo, a Rust backtester, new tabs |

### Phase 1 (MVP) roadmap: one feature per step

Each step is one prompt and touches 1–3 files. You review and commit after each step. Tick the box when it's done.

| # | Feature | Files (roughly) | Needs keys? |
|---|---|---|---|
| [x] 1 | **Secret guard:** gitleaks runs before every commit (pre-commit framework) | `.pre-commit-config.yaml` | No |
| [x] 2 | Python backend skeleton + settings loader that reads `.env` safely | `backend/pyproject.toml`, `backend/green_bull/settings.py` | No |
| [x] 3 | First data: fetch SPY's latest price from Alpaca (smoke test). Free plan = IEX feed only, so the price can differ slightly from the consolidated price | `backend/scripts/check_alpaca.py` | Alpaca |
| [x] 4 | Watchlist as a starting-data file (section 3) + loader | `backend/green_bull/watchlist.yaml`, `watchlist.py` | No |
| [x] 5 | Market data service: snapshots + daily bars for the whole watchlist, behind a `MarketDataProvider` interface | 1–2 files + tests | Alpaca |
| [x] 6 | Storage for daily bars: DuckDB file in `data/`, raw + adjusted, idempotent upserts | `bar_store.py`, `bar_sync.py` + tests | Alpaca (backfill only) |
| [x] 7 | API endpoint `/api/market/overview` (FastAPI) | `overview.py`, `api.py` + tests | — |
| [x] — | **Layout session (separate chat):** sketch the dashboard → [design/dashboard-layout.md](design/dashboard-layout.md) | `docs/design/` | — |
| [x] 8 | Frontend skeleton: Next.js app with the empty layout | `frontend/…` | — |
| [x] 9a | Data plumbing: the frontend polls `/api/market/overview` through a local proxy; the top line shows freshness (`as_of`) and data notes, the footer shows `data_source` | proxy config, generated API types, polling hook, display rules + tests | — |
| [x] 9b | Panel: indices (tiles, change with sign and arrow, sparklines) | 1–2 components + tests | — |
| [x] 9c | Panel: sector heat grid: the overview adds each sector's 5 stocks (70 symbols, two snapshot batches); ETF + stock cells, heat bins, legend | `overview.py`, `heat.ts`, 2 components + tests | Alpaca |
| [x] 9d | Market session: the API serves open / closed / closes-in (Alpaca's market clock, verify on its docs); the top line shows the session and "⚠ Delayed" when `as_of` is over 60 s old during the session | `market_clock.py`, `overview.py`, `api.py`, `display.ts`, `MarketStatus.tsx` + tests | Alpaca |
| [ ] 10 | News: Alpaca news → API → news panel | a few files | Alpaca |
| [ ] 11 | Calendar: FRED release dates + Finnhub earnings → agenda + countdown | a few files | FRED, Finnhub |
| [ ] 12 | Polish: tests, GitHub Actions, CodeQL, README screenshots | — | — |

**Prompt pattern for each step**

```
Step <N> of the MVP roadmap: <feature>.
Goal: <what works afterwards, in one sentence>.
Scope: <expected files>. Nothing beyond this step.
First a short plan, then wait for my OK. After building: explain the key
decisions, how to test it, and suggest a commit message. Do not commit.
```

## 3. Market scope

- **Primary:** US equities, indices and sectors (data, forecasting, trading).
- **Secondary, a compact global context panel:** US-listed ETFs and macro series, used for display and as model features.

### Watchlist (names checked against State Street's SPDR holdings pages on 2026-12-09; the data lives in `backend/green_bull/watchlist.yaml`, re-check about quarterly)

**Major indices.** Live prices come from the ETF; the official index level comes from end-of-day data.

| Index | ETF proxy |
|---|---|
| S&P 500 | SPY |
| Dow Jones Industrial Average | DIA |
| Nasdaq-100 | QQQ |
| Russell 2000 | IWM |
| VIX (volatility) | VIX index (end-of-day, from FRED or CBOE) |

**11 GICS sectors (SPDR ETFs), with about 5 large names each**

| Sector | ETF | Names (draft) |
|---|---|---|
| Information Technology | XLK | AAPL, MSFT, NVDA, AVGO, AMD |
| Communication Services | XLC | META, GOOGL, APP, DIS, TTWO |
| Consumer Discretionary | XLY | AMZN, TSLA, HD, MCD, TJX |
| Consumer Staples | XLP | WMT, COST, PG, KO, PM |
| Health Care | XLV | LLY, JNJ, ABBV, MRK, UNH |
| Financials | XLF | BRK.B, JPM, V, MA, BAC |
| Energy | XLE | XOM, CVX, COP, WMB, PSX |
| Industrials | XLI | GE, RTX, CAT, GEV, UNP |
| Materials | XLB | LIN, NEM, VMC, ECL, SHW |
| Utilities | XLU | NEE, SO, DUK, CEG, AEP |
| Real Estate | XLRE | WELL, PLD, EQIX, AMT, PSA |

**Global context panel**

| Theme | Instruments |
|---|---|
| Regions | EWJ (Japan), FXI (China), VGK (Europe), EWG (Germany), EEM (Emerging) |
| FX | UUP (US dollar), EUR/USD, USD/JPY (IBKR IDEALPRO, or FRED) |
| Rates | US 2-year and 10-year yields, German Bund yield (FRED) |
| Commodities | Oil, gold, copper |
| Global calendar | FOMC, ECB, BoJ, BoE, China PMI and GDP, OPEC+ |

The starting watchlist is 76 tradable symbols (plus VIX, which is end-of-day only). IBKR allows about 100 simultaneous live lines, so in phase 2 the core list (indices, sector ETFs, global ETFs) streams live and the single stocks can poll.

**Interactive watchlist:** the list above is only the **starting data**. Watchlist entries live in the database, and the UI lets you add or remove stocks.
Live streaming must still respect IBKR's limit of about 100 live lines: stocks beyond the core list poll instead of stream.

### Calendar (decided at a high level; detailed contents after research)

| Category | Examples | Tier |
|---|---|---|
| Fed | FOMC decision, press conference, projections, minutes, Chair testimony, Jackson Hole | High |
| Top US data | Jobs report, CPI, PCE, GDP | High |
| Other US data | Retail sales, ISM, PPI, JOLTS, jobless claims, consumer sentiment | Medium |
| Earnings | Watchlist names (the earnings list grows and shrinks with the watchlist) | High |
| Market structure | Holidays and half days, options expiry, quad witching, index rebalances | Medium |
| Treasury | Bond auctions, quarterly refunding | Medium |
| Global | ECB, BoJ, BoE, China PMI and GDP, OPEC+ | Medium/High |
| Geopolitics | *Later:* LLM extracts candidate events from news; you approve them | Varies |

- **Views:** a week view as the main calendar; a "today" agenda on the dashboard; a countdown to the next high-importance event.
- **Data releases** should show consensus, actual and surprise where we can get them (research free consensus sources).
- **Later:** a calendar feed you can subscribe to in Google Calendar.
- **Later:** notifications by **push and email** (for example "CPI in 30 min", "NVDA reports after close today"). Candidates: browser push through a service worker, or ntfy, Pushover or Telegram for push; Resend's free tier for email.
- **Research first:** which events actually move markets and volatility (Andersen et al. 2003; Lucca & Moench 2015), and the free data sources for dates and consensus.

## 4. Data sources

| Need | Source | Cost | Notes |
|---|---|---|---|
| Prices, MVP (phase 1) | **Alpaca** (paper account): daily and minute history since about 2016; multi-symbol snapshots; IEX stream (30 symbols) | $0 | Simple web API, no gateway. Free plan: real-time is IEX only; historical SIP is allowed except the latest 15 min, so daily bars use SIP |
| Live quotes, phase 2 (private only) | **IBKR**: "US Real-Time Non Consolidated Streaming Quotes", IDEALPRO FX | $0 (fee waived) | Needs the API acknowledgement plus non-professional and non-commercial status; accessed through IB Gateway and `ib_async` |
| Backup prices | Finnhub, IBKR delayed | $0 | Check the display terms of each |
| Macro series and release calendar | **FRED** | $0 | |
| Earnings calendar | Finnhub (candidate) | $0 | |
| News (core) | **Alpaca News API (Benzinga)**: stream plus history since 2015 | $0 | See [research/news-sources.md](research/news-sources.md) |
| News (primary sources) | Fed, SEC, BLS, BEA, Treasury RSS | $0 | Likely OK to show publicly |
| News (premium headlines) | WSJ and FT RSS → click through to university library accounts | $0 | Private app only |
| News (supplements) | Finnhub, Marketaux free; Tiingo ($30) optional | $0 | IBKR API news is paid, so skip it |
| Filings | SEC EDGAR | $0 | |
| World events and "buzz" | GDELT | $0 | Noisy; for the forecasting features |
| Research data (notebooks) | Alpaca minute bars (realized volatility), FRED; WRDS not available | $0 | Research use only, never served by the app |
| Possible upgrade | Massive (formerly Polygon) with student discount, Alpaca SIP $99/mo | — | Only if a feature really needs it |

University library Bloomberg Terminal: use it to validate and compare against our numbers; it can't feed the app.

## 5. Data licensing: a hard constraint

- Exchange data from IBKR (and from most free APIs) is licensed for **your own display only**.
  Showing your own screen is fine. **Serving it to other people over a URL is redistribution and is not allowed.**
- Therefore:
  - **Private app** (local): may show IBKR live data.
  - **Public site**: uses only data whose terms allow public display, or **replay mode** (recorded historical data played back), plus our **own** paper-trading results.
- **Alpaca (read 2026-12-10):** its Terms and Conditions allow "personal and non-commercial" use only, and forbid copying, republishing or **publicly displaying** the Content without Alpaca's written consent. Making the data available to others through your own app needs 30 days' written notice. So Alpaca prices must **not** appear on the public site, in public screenshots (including the README), or in the devlog. Use placeholder or replay data for those. The terms can change; re-read them before any public release.
- Every data provider is wrapped behind one **`MarketDataProvider` interface**
  (`ibkr`, `delayed`, `replay`, …), and the choice is configuration, not code.

## 6. System architecture

```
  PUBLIC (internet)                                   PRIVATE (local / Tailscale only)
  ┌───────────────────────────────┐                   ┌───────────────────────────────┐
  │ Web app (Next.js, TypeScript) │                   │ Private UI: live IBKR prices, │
  │  • Dashboard                  │                   │ positions, orders, KILL SWITCH│
  │  • Forecasting                │                   └───────────────┬───────────────┘
  │  • Trading results (read-only)│                                   │
  └───────────────┬───────────────┘                   ┌───────────────┴───────────────┐
                  │                                   │ Trading engine (Python)       │
  ┌───────────────┴───────────────┐   one-way push    │ data → forecast → signal →    │
  │ API (Python, FastAPI)         │ ◄──────────────── │ risk checks → orders          │
  │ + DB (DuckDB; Postgres later?)│   daily results   └───────────────┬───────────────┘
  └───────────────┬───────────────┘                                   │
                  │                                   ┌───────────────┴───────────────┐
  ┌───────────────┴───────────────┐                   │ IB Gateway → IBKR PAPER acct  │
  │ Scheduled ingestion jobs      │                   └───────────────────────────────┘
  │ (FRED, news, calendar, EOD)   │
  └───────────────────────────────┘
```

**Rules**
1. **The trading engine runs in code, not in the website.** The UI monitors and controls; it never contains trading logic.
2. **The brokerage connection is never exposed to the internet.** The private part runs locally or on Tailscale.
3. **Results go one way, private → public**, as end-of-day summaries. The public side can't reach the broker.
4. **Paper account only during development** (port 7497). The live account stays read-only for the API.
5. **Publish every trading day's results, including losses,** from day one.

## 7. Tech stack (initial; each choice gets a short decision record when we make it)

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js + React + TypeScript, Tailwind CSS v4 holding the design tokens; pnpm (see [decision 0005](decisions/0005-frontend-toolchain-and-styling.md)) | Industry standard; typed UI |
| Charts | TradingView `lightweight-charts` (financial charts), a general charting library for the rest | Professional-looking price charts, open source |
| Backend API | Python + FastAPI | Same language as data and ML; async; generates docs automatically |
| Database | **DuckDB** (local file in `data/`, see [decision 0003](decisions/0003-daily-bar-storage-duckdb.md)); Postgres if we outgrow one writer process | Fast time-series analytics, zero setup; data is private anyway (§5) |
| Scheduling | Prefect or Dagster (to decide), cron at first | Visible, retryable pipelines |
| ML / MLOps | statsmodels, `arch` (GARCH), scikit-learn, MLflow | Standard tools for forecasting and experiment tracking |
| LLM | FinBERT (local, bulk sentiment) + Claude (daily summaries, event tagging) | Keeps API costs low |
| Broker | IBKR through IB Gateway + `ib_async` | Account already exists; paper account included |
| Infrastructure | Docker, GitHub Actions, Tailscale; Vercel and Supabase/Neon free tiers | $0 to start |
| Later | Rust (PyO3) for the backtester | A real speed need, and a learning goal |

## 8. Research to build on (forecasting and trading phases)

- Volatility: Engle (1982) ARCH; Bollerslev (1986) GARCH; Corsi (2009) HAR-RV; Diebold & Yilmaz (2009, 2012) spillover index.
- News and sentiment: Tetlock (2007); Baker, Bloom & Davis, Economic Policy Uncertainty index; Araci (2019) FinBERT; Lopez-Lira & Tang (2023) on LLMs and stock returns.
- Backtesting discipline: López de Prado, *Advances in Financial Machine Learning* (purged cross-validation, backtest overfitting).

## 9. Open questions

- [x] IBKR: market-data forms done, paper account enabled, market-data sharing on.
- [x] Watchlist names: **largest by weight** in each sector ETF (check against current holdings when building).
- [x] Public hosting: when the MVP works; no rush.
- [x] LLM budget: up to $30/mo (expected use about $5–10).
- [x] Forecast horizons: **1 day, 1 week (5 trading days), 1 month (22 trading days)**; compare the monthly forecast against VIX.
- [x] News sources researched ([research/news-sources.md](research/news-sources.md)); still to do: verify the terms of each.
- [x] Alpaca market data terms read (2026-12-10): personal and non-commercial use only; no public display without written consent (see section 5). Still open: the terms of the other providers (Finnhub, FRED, Marketaux), and whether any source may show data publicly.
- [x] Experience: has used Python, TypeScript/React, SQL, Docker and Git; short refreshers when needed.
- [x] Target role: broad (fintech, finance, software); use the project to explore.
- [x] WRDS: not available for now. Historical intraday data for realized volatility comes from Alpaca's free historical minute bars (since about 2016) and IBKR history.
- [x] Public GitHub repo from day one, under the security rules in section 10.
- [x] Dashboard layout: variant C "Workstation" ([design](design/dashboard-layout.md)). Left rail, a 12-column grid placed from a layout array in `react-grid-layout`'s shape (drag-and-drop later swaps the renderer), dark, finance red/green tuned for colour-blind readers.
- [x] Data storage choice: **DuckDB**, one local file in `data/`, holding raw and adjusted daily bars ([decision 0003](decisions/0003-daily-bar-storage-duckdb.md)). Limit: one read-write process, so a future scheduler runs inside the API process, or we move to Postgres.

## 10. Security and legal rules (repo is public)

1. **Nothing from the real-money account ever goes into the repo:** no account IDs, no credentials, no positions, no statements.
2. Secrets live only in a local `.env` file (git-ignored). The repo has a `.env.example` with placeholder values.
3. Turn on GitHub **secret scanning and push protection**, and add a pre-commit secret scanner (e.g. gitleaks).
4. During development, code connects only to **paper accounts** (IBKR paper on port 7497; Alpaca paper). The live IBKR login is read-only for the API.
5. **No licensed data in the repo:** no IBKR or market-data dumps, no WSJ/FT or Benzinga article text. Commit code and configuration only. Sample data must come from public-domain or permissively licensed sources.
6. The public site follows the data-licensing rules in section 5, and every page carries a "paper trading / not investment advice" note.

## 11. How we work with AI

- **AI writes most of the code; you act as tech lead:** you set direction, review every change, and must be able to explain every file.
- **Per step:** plan the step (Plan mode) → AI implements a **small** change → you review the diff → ask "why" until it's clear → commit.
- Use Claude Code's **Explanatory output style** (insights on design choices while it codes) rather than the Learning style (which asks you to write the code yourself).
- Project rules live in `CLAUDE.md`. Important choices get short decision records in `docs/decisions/`.
- From time to time: "explain this module to me" or "quiz me on this code" sessions, which is good interview preparation.

## 12. Decision log

| Date | Decision |
|---|---|
| 2026-12-10 | US-first, with a compact global context panel |
| 2026-12-10 | Live data via IBKR's free non-consolidated feed; no paid data for now |
| 2026-12-10 | Public site never shows IBKR data; it shows public-safe data, replay mode and our own results |
| 2026-12-10 | Trading engine runs privately; results are pushed one way to a public results tab |
| 2026-12-10 | Build order: dashboard first, trading later |
| 2026-12-10 | Watchlist: 4 index ETFs + VIX, 11 SPDR sector ETFs × about 5 names, global panel |
| 2026-12-10 | Watchlist is interactive (add/remove in the UI), stored in the DB |
| 2026-12-10 | Calendar: week view, today agenda, countdown; contents finalised after research |
| 2026-12-10 | Later: Google Calendar feed, push and email alerts, LLM-extracted geopolitical events |
| 2026-12-10 | LLM budget up to $30/mo; news processing in tiers: rules/dedup → FinBERT (local) → Haiku tagging → one Opus/Sonnet daily briefing |
| 2026-12-10 | Forecasting: benchmark "tournament" from naive → ARIMA/GARCH/HAR → ML → foundation models (TimesFM, Chronos, Moirai) |
| 2026-12-10 | Alpaca: individual Trading API account (paper), for news and historical bars; not the Broker API |
| 2026-12-10 | Repo public from day one; strict separation from the real-money account |
| 2026-12-10 | AI-first coding, with you as reviewer; Explanatory output style |
| 2026-12-10 | MVP: good-looking dashboard using several APIs and libraries; expand later |
| 2026-12-10 | Providers by phase: Alpaca for the MVP (prices, history, news); IBKR as the main live source from phase 2; broker for trading decided in phase 4 |
| 2026-12-10 | Career goal broad (fintech, finance, software): the project deliberately covers data engineering, ML, quant and software |
| 2026-12-10 | Backend API: FastAPI (see [decision 0001](decisions/0001-use-fastapi-for-the-backend-api.md)) |
| 2026-12-10 | Secret guard: gitleaks via the pre-commit framework, pinned to v8.30.1 |
| 2026-12-10 | Docs: few hand-written files (ADRs, devlog); generate reference from code; "definition of done" in CLAUDE.md |
| 2026-12-10 | Market data: `MarketDataProvider` Protocol returning frozen dataclasses; snapshots on IEX, completed daily bars on SIP adjusted for splits and dividends; batches of 50 symbols (see [decision 0002](decisions/0002-market-data-provider-interface.md)) |
| 2026-12-10 | Storage: DuckDB file (`data/green_bull.duckdb`); one `daily_bars` table keyed by symbol + date + adjustment, holding raw and adjusted bars; raw synced incrementally (7-day overlap), adjusted refreshed in full each run; raw SQL with bound parameters (see [decision 0003](decisions/0003-daily-bar-storage-duckdb.md)) |
| 2026-12-10 | API: plain `def` FastAPI endpoint with an app factory; 10 s in-memory snapshot cache; per-request read-only DuckDB connection; missing data degrades to stored closes plus `notes`; loopback only with a host guard (see [decision 0004](decisions/0004-api-snapshot-cache-and-duckdb-access.md)) |
| 2026-12-10 | Dashboard layout: variant C "Workstation": left rail; index strip, sector × stock heat grid, global context, next event, today, news on a 12-column grid placed from a layout array (react-grid-layout shape); dim dark theme; red/green tuned for colour-blind readers plus sign and arrow; freshness from `as_of`; source and disclaimer footer on every page (see [design](design/dashboard-layout.md)) |
| 2026-12-10 | Frontend: Next.js 16 + React 19 + TypeScript 5.9 in `frontend/`, pnpm 12 (dependency install scripts off, 1-day release age), Node 26 LTS; Tailwind CSS v4 with the design tokens in `@theme` and Tailwind's defaults off; IBM Plex via `next/font`; inline SVG icons; tested `placePanel` → CSS variables, array order = reading order; Vitest for logic, Playwright for layout geometry (no page scroll at 1440×790); ESLint + Prettier; dev and start bound to 127.0.0.1 (see [decision 0005](decisions/0005-frontend-toolchain-and-styling.md)) |
| 2026-12-10 | Frontend data: Next.js `rewrites` proxy `/api/*` → FastAPI on loopback (passes the host guard); types generated with openapi-typescript (`pnpm api:types`, committed); TanStack Query polls every 15 s and keeps the last data on errors; New York time via `Intl`; neutral freshness text until the API serves the market session; tests mock the API with invented data (see [decision 0006](decisions/0006-frontend-data-fetching.md)) |
| 2026-12-10 | Indices panel: own SVG sparklines from tested pure functions (live price is the newest point, one point per New York day); display rules `changeText` / `closeTag` / `priceDisplay` tested first; no jsdom or React Testing Library yet (Playwright checks rendering; add RTL with the first component that has behaviour of its own); VIX as a "not connected yet" tile; lightweight-charts kept for real price charts (see [decision 0007](decisions/0007-indices-panel-sparklines-and-tests.md)) |
| 2026-12-10 | Sector heat grid: the overview serves each sector's stocks (`SectorQuote` = `Quote` + `stocks`; 70 symbols, at most 12 Alpaca calls/min); 7 bins, a boundary value goes to the stronger bin, decided by size on the printed (2-decimal) value shared with `changeText`; whole class names per bin, tested against the tokens; "no data" = dashed outline, no fill; stale cells keep their colours and get a corner mark; no arrow in cells; a native `<table>` with screen-reader column heads; container queries fit 1200 and 1440 px (see [decision 0008](decisions/0008-sector-heat-grid.md)) |
| 2026-12-10 | Market session: Alpaca's market clock (`/v2/clock`, plus today's `/v2/calendar` open while open) on the **paper** Trading API host, fixed in code; a `MarketClock` Protocol separate from `MarketDataProvider`; cached until the next open or close (at most 1 h; failures not cached); served as `session` on `/api/market/overview`, null plus a note when unknown; the browser ticks the countdown and decides "Delayed" (open only, `now − max(as_of, opened_at)` > 60 s, exactly 60 s not delayed); closed and unknown stay neutral; pre- and after-hours count as closed (see [decision 0009](decisions/0009-market-session.md)) |
