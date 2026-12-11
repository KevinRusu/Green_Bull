# 0009. Market session: Alpaca's paper market clock, a `session` field on the overview, browser-side countdown and "Delayed"

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 9d: the top line should say whether the US equity market is open ("Market open, closes in 2 h 13 min" / "Market closed, opens Mon 09:30 ET"). During the regular session it should also warn "⚠ Delayed" in amber when the newest trade (`as_of`) is more than 60 s old ([design](../design/dashboard-layout.md) section 4). Until now the top line showed neutral freshness only (ADR 0006).

Facts that shaped the choices, checked on 2026-12-10 on each source's own pages:

- **Alpaca's market clock** is part of its *Trading API*: `GET /v2/clock` returns `timestamp`, `is_open`, `next_open` and `next_close`, with New York offsets. The docs list two hosts: Paper `https://paper-api.alpaca.markets` and Live `https://api.alpaca.markets`.
  - The docs don't say whether `is_open` covers only the regular session. Their example (09:30 / 16:00) points to the regular session.
- **Alpaca's calendar:** `GET /v2/calendar` gives each market day's open and close, "taking into account early closures", for 1970 to 2029.
  - A newer `/v3/clock` adds a `phase` field (pre, core, post, …).
- **alpaca-py 0.45.0** (Apache-2.0):
  - `TradingClient(..., paper=True).get_clock()` calls `/v2/clock`; `paper=True` selects the paper host.
  - `Calendar.open` comes back as a naive datetime (New York time).
  - There is no wrapper for `/v3/clock`.
- **Rate limit:** no current Trading API page gives one. A 2022 Alpaca support article says 200 requests a minute per account.
- **Local calendar libraries:**
  - exchange_calendars 4.13.4 (Apache-2.0) and pandas_market_calendars 5.7.1 (MIT, needs pandas ≥ 2.3).
  - Both ship their holiday rules as package code, so new or one-off closures arrive only by upgrading.
- CLAUDE.md: broker code talks to **paper** accounts only.

## Options considered

**Clock source**

| Option | Pros | Cons |
|---|---|---|
| **Alpaca `/v2/clock`** (+ today's `/v2/calendar` while open) | The exchange's own schedule: holidays, half days and short-notice closures with no code; already a dependency | A network call; needs keys; the regular-session meaning of `is_open` is inferred from the docs' example, not stated |
| exchange_calendars / pandas_market_calendars | Works offline and without keys; also gives pre- and after-hours | Brings pandas; only as current as the installed version; a second source that can disagree with the broker |
| Hard-coded Mon–Fri 09:30–16:00 ET | Trivial | Wrong on about 13 days a year (holidays, half days) |

**Where it is served:** a **`session` field on `/api/market/overview`** (one poll; `as_of` and the session come from the same response; one fixture and one mock) · a separate `/api/market/session` (its own cadence, but a second query, mock and fixture).

**Interface:** extend `MarketDataProvider` · **a separate `MarketClock` Protocol**. Prices and sessions are separate concerns. A replay provider needs a simulated clock, and IBKR's would come from contract trading hours, not its price stream.

**No keys, or the clock fails:** **`session: null` + a note** (the top line stays neutral) · fall back to a local library · fall back to hard-coded hours.

**Countdown:** **plain arithmetic + the `Intl` formatters already in `display.ts`** · date-fns or Temporal (a dependency for a few lines).

## Decision

**Clock source and paper rule**
- **`AlpacaMarketClock`** reads `/v2/clock`. While the market is open, it also reads today's `/v2/calendar` day for the real open time (`opened_at`; late opens included).
- **Paper only:** `from_settings` builds `TradingClient(..., paper=True)` in code and never reads a setting for it. A test checks the paper base URL.
- Every failure becomes `MarketClockError`, carrying only the HTTP status (the original error, which carries the key, is not chained).

**Cache**
- **`CachedClock`** keeps a reading until its next open or close, and at most 1 hour (`CLOCK_MAX_AGE`, for closures announced after the reading).
- A reading already past its transition is kept only 10 s (`STALE_READING_RETRY`).
- Failures are not cached, and one lock lets simultaneous requests share one call.
- Expiry uses wall time, not `time.monotonic`: it is a moment of the day, not a duration.

**API shape**
- **`MarketOverview.session`** (`MarketSession`: `is_open`, `next_open`, `next_close`, `opened_at`, `as_of`, all UTC) is null when the clock can't be read, with the note "Market session unknown…".
- `build_overview` takes the clock as a required keyword argument, and `NoClock` stands in without keys.

**Display rules** (pure functions in `display.ts`, tested first)
- **Session state:** worked out in the browser each second from the last reading. It is open while `is_open` and before `next_close`, so the countdown ticks and the session flips at the close without a poll.
- **Countdown:** rounded down, in `formatAge`'s units ("47 min", "2 h 13 min", "under 1 min").
- **Day of the next open:** "today", "tomorrow", a short weekday for up to 6 days ahead, then "Thu 17 Dec". The time comes from `next_open`.
- **Delayed:**
  - only while open;
  - `now − max(as_of, opened_at) > DELAYED_AFTER_MS` (60 000 ms), so exactly 60 s is not delayed;
  - in the first minute after the open, last night's trade does not count;
  - with no live price at all, it is not shown (the data notes say why).
- **Amber only for Delayed.** Closed and unknown are neutral text. The Delayed line is not a live region, because its age changes every second.

**Extended hours:** pre-market and after-hours count as closed. The top line shows "Market closed, opens …" with neutral freshness, never "Delayed".

## Consequences

**Alpaca calls and dependencies**
- Alpaca calls rise by about 30 to 60 a day (clock, plus the calendar while open), next to up to 12 a minute for snapshots. Without keys the API still starts and says "session unknown".
- `requests` is now a direct backend dependency (`MarketClockError` catches its network errors). It was already installed through alpaca-py.

**What the dashboard shows**
- The session text and "Delayed" come from the browser's clock against the server's timestamps. We accept clock skew: a Mac synced over NTP is within about 1 s, and negative ages show 0, as in `freshnessText`. A browser clock a minute fast would show "Delayed" a minute early.
- Right after the close, the top line says only "Market closed" until the next poll (at most 15 s) brings the next open.
- No "Pre-market" or "After hours" label: that needs `/v3/clock`'s `phase`, which alpaca-py doesn't wrap. A thin pre-market IEX trade shows only through its age in the freshness text.

**Interfaces and tests**
- Later clocks (IBKR trading hours, a replay clock) implement `get_session()` and leave the API and UI unchanged.
- Tests use invented sessions only: the pytest fakes, the Vitest cases, and the Playwright fixture, whose default overview is now an open session moved through time with `page.clock`. The top line fits on one line at 1200 and 1440 px in its two longest states.
- ADR 0004's note that "market-open status" was not covered is resolved here.
