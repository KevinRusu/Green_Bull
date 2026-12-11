# 0007. Indices panel: own SVG sparklines, pure display rules + Playwright (no jsdom yet), VIX as a "not connected" tile

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 9b fills the "Major indices" panel from `GET /api/market/overview` ([design](../design/dashboard-layout.md) sections 3–5): name, price, change % with sign, arrow and colour, and a 30-close sparkline whose end dot carries today's direction. Facts that shaped the choices (versions and licences from the npm registry, lightweight-charts' terms from its README and docs, 2026-12-10):

- The panel is 2 grid rows (90 px) and 12 columns; at the 1200 px breakpoint each of 5 tiles is about 219 px wide.
- `history` holds up to 30 **raw** (as traded) completed closes; the live price comes from an IEX snapshot. A bar sync after the close can already have stored today's bar.
- ARCHITECTURE.md §7 plans **lightweight-charts** for the later price charts. Its Apache-2.0 licence asks for the NOTICE text **and** a link to tradingview.com on any public page that uses it; the `attributionLogo` (on by default) covers the link but not the NOTICE.
- ADR 0005 left "jsdom + React Testing Library" open for step 9.
- The API does not serve VIX (end of day, FRED or CBOE later; design section 8).

## Options considered

**Sparkline**

| Option | Pros | Cons |
|---|---|---|
| **Own SVG component + tested geometry function** | No dependency; edge cases (empty, one point, all equal) are unit-tested pure maths; renders on the server; coloured from our tokens | We own the scaling code; no tooltips (a sparkline doesn't need them) |
| lightweight-charts 5.4.0 (Apache-2.0, ~3.2 MB unpacked) | Already planned for price charts; its candle colours are our marks | Canvas, created in effects: 5 charts, browser-only, not testable in Node; axes, grid, crosshair to switch off; NOTICE + link on a public page |
| Recharts 3.11.3 (MIT, ~9 MB unpacked) | Declarative React API, useful for general charts later | Large for 5 lines; responsive container measures the DOM (empty or jumping first paint) |
| react-sparklines 1.7.0 (MIT) | Made for this | Last published 2022 |

**Component tests**

| Option | Pros | Cons |
|---|---|---|
| **Pure functions in Vitest + Playwright on the built app** | All logic is in pure functions; Playwright checks real rendering, computed colours and geometry; no new dependencies | A component-only bug shows up only in the slower browser run |
| jsdom 31.1.0 / happy-dom 21.0.4 + @testing-library/react 16.3.3 (MIT) | Fast component tests; common in jobs | 3 dependencies and a second environment; no layout engine, so it can't check sizes or overlap, the real risks here |
| @vitest/browser 5.1.2 (MIT) | Component tests in a real browser | Setup; overlaps with Playwright |

**VIX:** (a) a 5th tile marked "not connected yet" · (b) 4 tiles only · (c) a VIX ETF such as VIXY. VIXY holds short-term VIX futures and loses value over time to roll costs, so it does not track the index; rejected as misleading.

## Decision

- **Sparkline: our own SVG.** `src/lib/sparkline.ts` has two pure, tested functions. `sparklineValues(quote)` takes the closes and makes the live price the newest point, one point per New York day: appended when it's from a later day, **replacing** the last close when it's the same day (so the line ends at the price the tile shows), ignored for `last_close` or no price. `sparklineGeometry(values, w, h, pad)` maps them into an 80×36 box, each line scaled to its own min–max. `<Sparkline>` draws a grey line and a `*-mark` coloured end dot; it is `aria-hidden` because the tile prints the same facts.
- **Display rules** in `src/lib/display.ts`, test first: `changeText` (`▲ +0.62 %` / `▼ −0.37 %` / `◆ ±0.00 %` / `—`, flat decided on the value rounded to 2 decimals), `closeTag` ("Close 9 Dec", read from the date string, not parsed as UTC midnight), `priceDisplay` (`price_source` decides: live, dimmed `last_close` with tag, or "—"). One `tone` drives the arrow, text colour and end dot.
- **Tests: no jsdom or React Testing Library yet.** Components stay thin; Playwright (invented fixture only) checks tile texts, computed colours, sparkline point counts, the VIX tile, the API-down state, and that nothing leaves a tile, wraps or runs into the sparkline at 1200 px. **Trigger to add React Testing Library:** the first component with behaviour of its own (likely the watchlist editor or the calendar countdown).
- **VIX: option (a).** A static tile, "—" and "End of day; source not connected yet". The strip already has the design's five tiles.
- **Layout details:** each tile is a container query container; below 15rem the sparkline is 56 px wide instead of 80. The `last_close` tag sits on the change line, not beside the price: at 1200 px a tile has about 131 px for text and price + tag need about 140. The panel title is visually hidden (`Panel titleHidden`), kept for screen readers.

## Consequences

- No new dependencies. lightweight-charts arrives with the first real price chart, and with it the NOTICE and link on any public page.
- The sparkline draws **raw** closes: a split shows as a cliff. Rare for these ETFs; switch to adjusted closes if it happens.
- Each sparkline has its own scale: it shows shape, not size. The printed change % is what to compare across tiles.
- The VIX tile is hard-coded in the panel until the API serves VIX; then it becomes a normal tile with an "EOD" tag.
- Rendering bugs in components are caught only by Playwright, which builds the app first (about 10 s).
- The tag position differs from the mock (design section 4 updated).
