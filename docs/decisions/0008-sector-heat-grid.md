# 0008. Sector heat grid: sector stocks in the overview, bins decided on the printed value, a native table

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 9c fills "Sectors and their largest stocks" ([design](../design/dashboard-layout.md) sections 3–5): 11 GICS sectors in fixed order, each row the sector ETF plus its 5 largest stocks, every cell showing ticker and signed change % and filled by one of 7 heat bins, with a bin legend underneath. Facts that shaped the choices (versions and licences from the npm registry, 2026-12-10):

- `/api/market/overview` served only the 11 sector ETFs. The 55 stocks were already in DuckDB (`bar_sync` stores every `tradable_symbols()` symbol); only `build_overview` left them out.
- 4 indices + 11 ETFs + 55 stocks = 70 symbols: two snapshot batches of 50 (ADR 0002). The 10 s cache (ADR 0004) is keyed by the symbol set.
- The design gives 7 bins (≤ −2 · −2 to −1 · −1 to −¼ · ±¼ · ¼ to 1 · 1 to 2 · ≥ 2) but does not say which bin a value exactly on −1, −¼, ¼ or 1 falls in. `changeText` (ADR 0007) prints 2 decimals.
- JavaScript's rounding methods disagree at the last digit: 1.005 is 1.01 with `toLocaleString`, 1 with `Math.round(x*100)/100`, 1.00 with `toFixed(2)` (binary floating point stores 1.00499…).
- Tailwind only generates whole class names it finds in the source (ADR 0005).
- The panel is 8 × 9 grid cells (440 px tall). The cells are 117 px wide at 1440 px and 99 px at 1200 px (measured). The widest text, `BRK.B −12.34 %`, needs about 85 px.
- Candidate libraries: `@nivo/heatmap` / `@nivo/treemap` 0.99.0 (MIT, last published 2025-05-23), `d3-hierarchy` 3.1.3 (ISC), recharts 3.11.3 (MIT, has a Treemap).

## Options considered

**Stock data**

| Option | Pros | Cons |
|---|---|---|
| Frontend only, 55 "no data" cells | Smallest step | A panel that is 83 % empty; fixture and tests redone when stocks arrive |
| A separate backend step first | One branch per change | Branch juggling; the panel waits for a merge |
| **Both in this step, backend as its own reviewed slice** | Whole goal in one PR; the panel is built once against the real shape | A bigger PR |

**Response shape:** **`SectorQuote` = `Quote` + `stocks: list[Quote]`** (an added field: every existing reader of `sectors` still works) · a `{name, etf, stocks}` object (breaking) · a top-level `sector_stocks` map (two places to join).

**Boundaries:** **on a boundary → the stronger bin** (one rule: −2 and 2 go to the outer bins, as the design's "≤ −2 / ≥ 2" says, and the same at 1 and ¼) · on a boundary → the weaker bin (contradicts "≥ 2") · half-open intervals that are not mirrored around zero (+1 and −1 would differ in strength).

**Markup**

| Option | Pros | Cons |
|---|---|---|
| **Native `<table>`** | Screen readers announce row (sector) and column with each cell and move by row or column; no ARIA | Table layout rules (see Consequences) |
| CSS grid of `<div>`s (the design's lean) | Most layout control | 66 loose items to a screen reader, or `role="grid"`, which promises keyboard behaviour we would have to build |
| 11 labelled `<ul>`s | Good list reading | No column navigation |
| nivo / recharts / d3-hierarchy | Ready-made heat maps and treemaps | Heavy for a fixed 11 × 6 grid; nivo has been quiet for 18 months; d3-hierarchy is the right tool for a later weight-sized treemap |

**Stale (`last_close`) cells:** **keep fill and label colour, add a corner mark, the date in tooltip and accessible name** · secondary ink like the index tiles (fails contrast on the bright bins) · lower opacity (breaks the measured contrast) · an inline "Close 9 Dec" tag (no room in 99 px) · italics (hard to see on dark).

## Decision

- **The overview serves each sector's stocks** as `sectors[].stocks` (`SectorQuote`), in watchlist order, with the same rules as ETFs (live, else last close, else nulls; counted in `as_of` and `notes`). A stock's `name` is its ticker until the watchlist holds company names.
- **Bins: on a boundary, the stronger bin; decided by size, so a loss and the same-sized gain are equally strong; decided on the value as printed.** `printedPct` in `display.ts` is shared by `changeText` and `heatBin`, so a cell's colour always matches its printed number.
- **Whole class names per bin in `HEAT_CLASS`**, with a unit test that every colour class names a token in `globals.css`. Every cell has a 1 px border: transparent when filled, dashed `ink-3` with no fill for "no data", so missing never looks flat.
- **Cells show ticker and signed change, without the arrow** of the index tiles: the arrow costs about 10 px a cell, and sign plus fill already carry the direction.
- **A native `<table>`**: sector names as row heads, column heads for screen readers only (a visible head row would cost the height of a row). Each cell's visible text is `aria-hidden`; screen readers and the tooltip get one phrase, e.g. "XOM −2.00 %, Close 9 Dec" or "PM no data".
- **Stale cells** keep their bin colours and get a small corner mark; the legend adds "last close, not live" only when some cell is stale.
- **Fit:** container queries on the panel (`@3xl`, 48rem) switch the name column, font size and cell padding. In the narrow panel (1200 px) sector names take 2 lines at 11 px and cell padding is 4 px; numbers never shrink.

## Consequences

- **Alpaca calls:** one overview fetch is now 2 snapshot calls (70 symbols), so at most 12 a minute instead of ADR 0004's 6, against a limit of 200. The 10 s cache still serves any number of tabs with one fetch. If one batch fails, its symbols show their last close for up to 10 s.
- The response is about 4–5 times larger (about 90 KB with 30 closes per symbol): trivial on loopback. Stocks carry full history, ready for a sparkline on hover later.
- **A `<table>` shares spare height between rows in proportion to their content.** Rows with 2-line names grew and squeezed the others, so the name sits in a fixed 28 px box; a Playwright test checks that rows stay equal at 1440 and 1200 px.
- `BRK.B −12.34 %` fits at 1200 px with no room to spare. A three-digit move on a 5-letter ticker would truncate the ticker (never the number). Accepted as rare.
- A gain of exactly ¼ % is coloured, not grey: "flat" means less than ¼ % either way.
- No new dependencies. A treemap sized by index weight (design section 9) would bring `d3-hierarchy`.
- The heat-grid rules are pure functions (`src/lib/heat.ts`, Vitest); rendering, colours and geometry are checked by Playwright on the invented fixture.
