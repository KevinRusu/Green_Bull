# 0002. Market data provider: a Protocol with frozen dataclasses; SIP daily bars, IEX snapshots

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The dashboard needs snapshots (latest price, change since the previous close) and daily bars for the 76 watchlist symbols. Alpaca supplies them in phase 1; IBKR, delayed and replay providers follow (ARCHITECTURE.md section 5), so the rest of the app must not depend on Alpaca types.

Facts from Alpaca's docs (checked 2026-12-10, see `about-market-data-api`, `reference/stockbars`, `reference/stocksnapshots-1`):
- The free plan gives real-time data from IEX only. Historical SIP data is allowed except the latest 15 minutes. 200 historical calls/min.
- The bars `limit` counts bars across **all** symbols in a request, not per symbol. `adjustment` defaults to `raw`.
- Neither endpoint documents a maximum number of symbols per request, or what happens with an unknown symbol.
- alpaca-py 0.45 pages through bars itself and retries HTTP 429 and 504.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| Interface as `typing.Protocol` (structural) | Implementations and test fakes need no inheritance or import; idiomatic duck typing | Checked only by a type checker, and CI doesn't run one yet |
| Interface as `abc.ABC` (nominal) | A missing method fails at runtime, when the class is created | Every implementation must inherit from it; more coupling |
| Return types as frozen dataclasses | Light, immutable; the data was already validated by alpaca-py | No validation of their own |
| Return types as pydantic models | Validation and JSON serialization | Validates the same data a second time; heavier |

## Decision

- `MarketDataProvider` is a **Protocol** with `get_snapshots` and `get_daily_bars`. It returns **frozen dataclasses** (`Snapshot`, `DailyBar`, and result objects listing `missing` symbols). Pydantic stays at trust boundaries (`.env`, YAML, later HTTP input).
- Snapshots use the **IEX** feed (real-time). Daily bars use **SIP** (all exchanges), **completed sessions only** (`end` defaults to yesterday), adjusted for splits and dividends (`all`) by default.
- Requests are batched at **50 symbols**, bounded by date range and never by `limit`.
- HTTP 401/403 raises `MarketDataError` (no key values in it). Any other API error loses only its batch: those symbols go into `missing`.

## Consequences

- Phase 2 providers implement the same two methods; the API and UI don't change.
- SIP daily bars give full-market volume and true highs and lows for volatility work. Today's snapshot comes from IEX, so its previous close can differ by a few cents from the SIP close.
- Adjusted history changes after the fact whenever a new dividend or split arrives. Storage (step 6) must re-fetch or store raw prices plus adjustment factors.
- Without a type checker, a provider that doesn't match the Protocol is caught only by the editor or by tests until CI runs one (step 12).
