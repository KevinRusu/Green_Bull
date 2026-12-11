# Dashboard layout (design)

- **Status:** Accepted (layout session, 2026-12-10). Variant C, "Workstation".
- **Used by:** step 8 (frontend skeleton) and the panel steps 9–11. Step 8 rebuilds this design in Next.js; the mock itself is not code we keep.
- **Mock:** [interactive mock](https://claude.ai/artifact/1Wp55dKQZrKe3r8mvC5TXF) (private link, owner only). Keys: `f` shows the fold line, `s` simulates a stalled price feed.

![Dashboard layout, variant C. All numbers and headlines are invented.](dashboard-layout.png)

*Screenshot at 1440×790, the browser viewport of a 1440×900 laptop. **Every number, date and headline in it is invented**: no Alpaca data, so it may be shown publicly (ARCHITECTURE.md §5).*

## 1. The design in one paragraph

A dim, dense, dark workstation. A narrow left rail holds the tabs. A thin top line shows the market session, how fresh the prices are and any data problems. Below it, a 12-column grid fits on one laptop screen without scrolling. Index tiles with sparklines run across the top. A sector-by-stock heat grid takes the largest area. Global context sits underneath, and the right column holds the next big event, today's agenda and the news. Gains are green and losses red, as in finance. The shades are tuned so colour-blind users can still tell them apart, and the sign and arrow repeat the direction. A footer on every page gives the data source and the "paper trading, not investment advice" note.

## 2. Shell

| Part | Size | Contents |
|---|---|---|
| Left rail | 76 px wide, full height, sticky | Logo (bull, racing green, the only place brand green appears) · Dashboard · Forecasting · Trading · (spacer) · Settings. **Icon plus text label** on every item; the active item has a 3 px left bar and the panel background. |
| Top line | 42 px | Page title · market session ("Market open, closes in 2 h 13 min" / "Market closed, opens Mon 09:30 ET") · freshness ("Prices as of 13:45:52 ET (9 s ago)") · on the right: a "⚠ N data notes" button when the API returns `notes`. |
| Grid | 12 columns, 40 px rows, 10 px gap, 12/14 px padding | The panels in section 3. |
| Footer | 26 px | Left: the API's `data_source` text. Right: "Paper trading. Not investment advice." (ARCHITECTURE.md §10.6). |

Height check at 1440×790: 42 + 12 + (14 rows × 40 + 13 × 10 = 690) + 12 + 26 = 782 px. Everything sits above the fold.

## 3. Panels and grid

The layout is **data**, in react-grid-layout's item shape, so drag-and-drop later swaps the renderer without touching any panel:

```ts
type LayoutItem = { i: PanelId; x: number; y: number; w: number; h: number }; // 12 columns

const DASHBOARD_LAYOUT: LayoutItem[] = [
  { i: "indices", x: 0, y: 0,  w: 12, h: 2 },
  { i: "sectors", x: 0, y: 2,  w: 8,  h: 9 },
  { i: "global",  x: 0, y: 11, w: 8,  h: 3 },
  { i: "next",    x: 8, y: 2,  w: 4,  h: 2 },
  { i: "today",   x: 8, y: 4,  w: 4,  h: 4 },
  { i: "news",    x: 8, y: 8,  w: 4,  h: 6 },
];
// CSS grid now: grid-column: x+1 / span w; grid-row: y+1 / span h.
```

| Panel (`i`) | Priority | What it shows | Data (API status today) | Roadmap step |
|---|---|---|---|---|
| `indices` | 1 | 5 tiles in one divided panel: S&P 500, Dow, Nasdaq-100, Russell 2000 (ETF proxies) + VIX. Each: name, price, change % with sign and arrow, 30-close sparkline whose end dot carries today's direction. | `GET /api/market/overview` → `indices` ✅. VIX ❌ (end of day, FRED or CBOE later). | 9 |
| `sectors` | 2 | **Heat grid**: 11 rows (sectors, fixed GICS order) × 6 cells (sector ETF + its 5 largest stocks by weight). Each cell: ticker + signed change, filled by bin (section 5). The ETF column has a light inner left edge. Bin legend underneath. | `overview.sectors` ✅, each with its `stocks` ✅ (step 9c). | 9 |
| `next` | 3 | Next **high-tier** event: title, time, ticking countdown `hh:mm:ss`. | ❌ calendar | 11 |
| `today` | 3 | Today's agenda (New York time): time, title, tier badge (High / Medium / Low, as text). Past events greyed, with "Actual X, consensus Y". | ❌ calendar | 11 |
| `news` | 4 | Newest first: one-line headline (ellipsis, full text on hover), then time, source ("primary source" for Fed/SEC/BLS…), tickers. | ❌ news | 10 |
| `global` | 5 | 14 compact cells, 7 per row: regions (EWJ, FXI, VGK, EWG, EEM), FX (UUP, EUR/USD, USD/JPY), rates (US 2y, US 10y, Bund 10y, change in **bp**), commodities (oil, gold, copper). "EOD" tag on end-of-day values. | ❌ | **none yet** (see section 8) |

**Layout rules**
- Panels never know where they sit. Each sizes its contents to its own box (CSS container queries, not viewport media queries), so a panel still works when react-grid-layout resizes it.
- Panels scroll inside themselves when content overflows (news, agenda). The page itself does not scroll at 1440×790.
- Below about 1200 px wide: one column in priority order (indices, next, today, sectors, news, global). Phones are out of scope for the MVP; this fallback only keeps it usable.

## 4. Display rules: API state → what you see

These rules are logic, so they get tests first (CLAUDE.md).

| State | Shown as |
|---|---|
| Any number that is `null` | "—" (never `0.00`). |
| Direction | Sign **and** arrow **and** colour: `▲ +0.62 %` green, `▼ −0.37 %` red, `◆ ±0.00 %` grey. Use the real minus sign U+2212 so columns line up. |
| `price_source: "live"` | Normal text. |
| `price_source: "last_close"` | Value in secondary ink + a tag **"Close 9 Dec"** (the date of the last `history` point). The change is between the last two stored closes. In the index tiles the tag sits on the change line, not beside the price: a 1200 px tile has no room for both (ADR 0007). In a heat cell there is no room for a tag: the cell keeps its bin colours and gets a small corner mark, the date goes in the tooltip and the screen-reader text, and the legend explains the mark (ADR 0008). |
| `price_source: null` | "—" for price and change; in the heat grid a **dashed outline, no fill** ("no data"), which is deliberately different from a flat (grey) cell. |
| End-of-day series (VIX, FRED rates, FX, commodities) | Value + tag **"EOD 9 Dec"** or "EOD". |
| `notes` not empty | "⚠ 2 data notes" button in the top line (amber, icon + text); opens the notes verbatim. |
| Freshness | Top line shows **`as_of`** (newest trade time), not `generated_at` (when the server answered): a refresh time is not proof of fresh data. |
| Stale feed | During the regular session, if `as_of` is more than 60 s old: "⚠ **Delayed.** Prices as of …" in amber. Use the overall `as_of`, not each quote's `price_time`: IEX carries a small share of volume, so a thin ETF can go minutes without an IEX trade while the feed is fine. Exactly 60 s is not delayed. In the first minute after the open the age counts from the open, not from last night's trade (ADR 0009). |
| Market closed | Neutral text, not a warning: closed is normal. |
| Refetch | Keep the previous numbers on screen; no loading skeleton flashing every 15–30 s. Skeletons only on the very first load. |
| Sparkline | 30 stored closes as a quiet grey line + the live price as the last point (one point per New York day: a same-day live price replaces that day's stored close); only the end dot is coloured. |

## 5. Visual tokens

**Colours** (contrast measured with the dataviz skill's validator; text needs ≥ 4.5:1, marks ≥ 3:1)

| Token | Hex | Use | Contrast on panel |
|---|---|---|---|
| `--page` | `#1f232a` | Page background | — |
| `--panel` | `#272c34` | Panels, active rail item | — |
| `--panel-2` | `#2f353e` | Hover, popovers | — |
| `--line` | `#363c46` | Hairlines, borders | — |
| `--ink` | `#e9ecf1` | Main text, numbers | 11.9 |
| `--ink-2` | `#a7afba` | Labels, dimmed values (`last_close`) | 6.3 |
| `--ink-3` | `#8a93a0` | Meta text, column heads | 4.5 |
| `--up` / `--up-mark` | `#3cc0b0` / `#26a69a` | Gain: text / bars and dots | 6.3 / 4.7 |
| `--down` / `--down-mark` | `#f47064` / `#ef5350` | Loss: text / bars and dots | 4.9 / 4.0 |
| `--warn` | `#e7b33c` | Delayed, data notes (always with ⚠ and words) | 7.3 |
| `--brand` | `#3d8a63` | Logo only, never data | — |

**Why this red and green.** Pure green against pure red (`#0aac23`/`#dc3c3d`) scores 4.0 on the validator's deuteranopia check (target ≥ 8), so it is near-identical for the most common colour-vision deficiency. A green that leans teal keeps the finance convention and passes: 11.6 for marks, 10.5 for text. `#26a69a`/`#ef5350` are also lightweight-charts' default candle colours, so later price charts will match. A blue/orange palette (24.4) can come back later as a setting, a swap of these variables.

**Heat bins** (diverging around a grey midpoint; every up/down pair separates ≥ 9.8 under deuteranopia)

| Change % | ≤ −2 | −2 to −1 | −1 to −¼ | ±¼ | ¼ to 1 | 1 to 2 | ≥ 2 | no data |
|---|---|---|---|---|---|---|---|---|
| Fill | `#f47064` | `#bd3a35` | `#5a2b2c` | `#3a404a` | `#245d60` | `#15807c` | `#3cc0b0` | none, dashed `--ink-3` |
| Label | `#14171c` | white | white | white | white | white | `#14171c` | `--ink-2` |

The printed signed number in every cell stays the main channel; colour is for scanning. A value exactly on a boundary goes to the **stronger** bin (−2 and 2 to the outer bins, the same at ±1 and ±¼), decided by size on the value as printed (2 decimals): +0.249 prints "+0.25 %" and is coloured as +0.25 (ADR 0008). Heat cells show the sign without the arrow (no room).

**Type**
- **IBM Plex Sans** (400/500/600) for text and numbers; **IBM Plex Sans Condensed** (500/600) for tight labels: tickers in cells, sector names, column heads, the countdown.
- Sizes: 11 px (meta, tags, rail labels), 12 px (cells, labels), 13 px (base), 16 px (page title), 20 px (index prices), 26 px (countdown). Nothing below 11 px.
- `font-variant-numeric: tabular-nums` wherever numbers line up in columns, and on the ticking countdown (otherwise it jitters).
- Sentence case everywhere. No ALL-CAPS labels apart from tickers.

**Shape:** 3 px corner radius on panels and cells; no shadows except on popovers; hairlines one step off the surface.

## 6. Decisions and reasons

| # | Question | Decision | Why | Rejected |
|---|---|---|---|---|
| 1 | Panels and priority | Indices → sector heat grid → next event and today → news → global context | The 5-second test: "is the market up, what's driving it, what's next". The heat grid shows breadth (66 cells) at a glance. | A ranked "timing tower" with stocks behind a click (variant A). The ranking reorders daily and hides the stocks. A ranked layout can come back as a sort toggle. |
| 2 | Fixed grid vs drag-and-drop | Fixed CSS grid now, placed from a layout array in react-grid-layout's `{i, x, y, w, h}` shape | No dependency, keyboard-friendly, easy to explain; drag-and-drop later swaps one renderer. | react-grid-layout now: personal layouts, but adds a dependency, layout storage and accessibility work before we need them. |
| 3 | Navigation | Left rail, icon + label, 76 px | On a 16:10 laptop, height is scarcer than width; the top line stays free for status; a rail scales to more tabs (NN/g). | Top bar (variants A and B): cheaper in width, but mixes navigation with status. |
| 4 | Visual direction | Dim dark theme (not near-black), compact, IBM Plex, finance red/green tuned for colour-blind readers, brand green only in the logo | Owner's pick; long sessions of mostly numbers; the tuned red/green keeps the convention and passes the colour-blind check. | Light, roomy "morning briefing" (variant B), rejected by the owner. Blue/orange as default (kept as a later setting). |
| 5 | Responsive | Desktop first (1440×900); single-column fallback below ~1200 px; no phone design | The API runs on 127.0.0.1; phone access would need Tailscale later. One screen at a glance is the point (Few). | A designed phone view: cost now, little use yet. |
| 6 | Notes, licensing, stale data | Footer on every page (source + disclaimer); freshness from `as_of` in the top line; "Delayed" after 60 s in session; data notes behind a top-line button; missing ≠ flat | Section 4. Notes in one place keep the panels clean. The footer is part of the shell, so a future public page can't lose it. | Notes inside each panel (variants A, B): clearer for the one panel, but noisy when several panels degrade at once. |

Research behind these (NN/g on navigation and dark mode, Few on single-screen dashboards, Bloomberg's and Futubull's colour-blind work, trader-dashboard practice) is summarised in the layout session; the colour figures come from the dataviz skill's validator.

## 7. Libraries: design needs and candidates

ARCHITECTURE.md §7 fixes Next.js + React + TypeScript and lightweight-charts. The rest is **open for debate in step 8** (structure, styling, fonts, icons, tests) and step 9 (data). Verify versions, licences and APIs on each project's own pages before adopting.

> **Decided in step 8:** see [decision 0005](../decisions/0005-frontend-toolchain-and-styling.md). Styling went to **Tailwind CSS v4** (tokens in `@theme`), not the CSS Modules lean below; the other step-8 rows follow the lean.

> **Decided in step 9a:** see [decision 0006](../decisions/0006-frontend-data-fetching.md). Polling: TanStack Query; API types: openapi-typescript; reaching the API: Next.js rewrites; New York time: `Intl`. Sparklines and the heat grid stay for 9b and 9c.

> **Decided in step 9b:** see [decision 0007](../decisions/0007-indices-panel-sparklines-and-tests.md). Sparklines: own SVG; component tests: pure functions + Playwright, React Testing Library later; VIX: a "not connected yet" tile until the API serves it.

> **Decided in step 9d:** see [decision 0009](../decisions/0009-market-session.md). Session clock: Alpaca's market clock on the paper host, served as `session` on the overview; countdown and "Delayed" worked out in the browser with `Intl`; no calendar library.

> **Decided in step 9c:** see [decision 0008](../decisions/0008-sector-heat-grid.md). Heat grid: a native `<table>` (not a CSS grid of `<div>`s, for screen-reader row and column navigation) with tested `heatBin` and a class table; no library.

| Design need | Candidates | Lean | Decide in |
|---|---|---|---|
| Styling and tokens (section 5) | **CSS Modules + a `tokens.css` of CSS variables** · Tailwind CSS (tokens in its theme) · CSS-in-JS (runtime cost, awkward with React Server Components) | CSS Modules: the tokens map 1:1, no build plugin, plain CSS to learn. Tailwind is faster to write and very common in Next.js jobs. | Step 8 (decision record) |
| Fonts | `next/font/google` (downloads at build time and self-hosts: no browser requests to Google) · self-hosted files | `next/font` | Step 8 |
| Grid | Own `placePanel(item)` with CSS grid now · react-grid-layout later (v2 is a TypeScript rewrite with an explicit `layout` prop and per-breakpoint layouts) | Own function now | Step 8 (react-grid-layout: later) |
| Rail icons | Inline SVG components · lucide-react | Inline SVG (4 icons) | Step 8 |
| Sparklines | Own `<Sparkline>` SVG (about 30 lines) · lightweight-charts (one canvas chart each: heavy for 5 tiny lines) · Recharts | Own SVG | Step 9 |
| Heat grid | Plain CSS grid + a tested `binOf(change)` | Plain | Step 9 |
| Polling every 15–30 s, keep old data while refetching | TanStack Query (`refetchInterval`, keep previous data) · SWR (`refreshInterval`, `keepPreviousData`) · `fetch` + `setInterval` | TanStack Query or SWR | Step 9 (decision record) |
| API types | **openapi-typescript** from FastAPI's `/openapi.json` (types generated from code, as CLAUDE.md asks) · hand-written types (drift) · orval / hey-api (generated clients) | openapi-typescript | Step 9 |
| Reaching the API | Next.js `rewrites` proxy `/api/*` → `http://127.0.0.1:8000` · CORS on FastAPI | Proxy: the API sends no CORS headers, and its `TrustedHostMiddleware` (local hosts, port ignored) accepts proxied requests | Step 9 |
| New York times and the session clock | `Intl.DateTimeFormat` with `timeZone: "America/New_York"` (built in) · date-fns-tz · Temporal polyfill | `Intl` | Step 9 |
| Price charts (later) | lightweight-charts (Apache-2.0; check its attribution requirement) | Planned | Later |
| Tests | Vitest + React Testing Library (display rules, bins, layout placement) · Playwright (screenshot at 1440×790, no page scroll) | Both | Step 8 |
| Lint and format | ESLint (Next.js config) + Prettier · Biome | Next.js default + Prettier | Step 8 |

## 8. Not served by the API yet

| Need | Where it could come from | Note |
|---|---|---|
| VIX | FRED (end of day) or CBOE | `end_of_day_indices` in `watchlist.yaml` already lists it. |
| ~~Market session (open / closed / closes in)~~ | Alpaca's market clock and calendar | ✅ Served since step 9d as `overview.session` ([ADR 0009](../decisions/0009-market-session.md)). |
| Calendar (`next`, `today`) | FRED release dates + Finnhub earnings | Step 11. |
| News | Alpaca News (Benzinga) + primary-source RSS | Step 10. Headlines are untrusted input: render as text, never as HTML. |
| Global context | ETFs from Alpaca; rates and FX from FRED | **No roadmap step yet**: propose one after step 11. |

## 9. Open questions

- Global context needs its own roadmap step (section 8).
- Pre-market and after-hours (decided in step 9d): they count as closed, so the top line shows "Market closed, opens …" with neutral freshness and never "Delayed". A "Pre-market" label would need Alpaca's `/v3/clock` `phase`; later.
- The "Delayed" threshold (60 s) may need tuning once real polling runs.
- Later: a sort toggle on the heat grid (GICS order vs ranked), cell size by index weight (treemap), a blue/orange setting, drag-and-drop panels.
