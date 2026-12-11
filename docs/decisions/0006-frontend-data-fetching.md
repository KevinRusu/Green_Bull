# 0006. Frontend data: Next.js proxy, generated API types, TanStack Query polling, Intl for New York time

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 9a connects the dashboard shell to `GET /api/market/overview` (ADR 0004). The top line shows freshness from `as_of` and a "⚠ N data notes" button; the footer shows the API's `data_source`. Panels get data in 9b and 9c. Facts that shaped the choices (versions from the npm registry, behaviour from each project's own docs, 2026-12-10):

- The design asks for polling every 15–30 s that **keeps the previous numbers on screen** while refetching and when a refetch fails (design §4).
- The API runs on `127.0.0.1:8000`, sends no CORS headers, and its `TrustedHostMiddleware` rejects a non-local `Host` (ADR 0004). The Next server runs on `127.0.0.1:3000` (ADR 0005).
- CLAUDE.md: reference types are generated from code, never hand-written.
- `as_of` is UTC; the dashboard shows New York time, which switches between EST and EDT.
- The API does not serve the market session (open, closed, closes in), so "Delayed" and "Market closed" can't be told apart yet (design §8).
- Alpaca data is personal use only (ARCHITECTURE.md §5): tests must not call the real API.

## Options considered

| Need | Options | Pros | Cons |
|---|---|---|---|
| Polling | **TanStack Query 5.108.7** (MIT) | `refetchInterval`; pauses in hidden tabs by default; documented to keep the last `data` next to `error` after a failed refetch (`isRefetchError`); request dedup; retries; will also handle watchlist mutations | About 13 kB gzipped; a provider; concepts to learn |
| | SWR 2.5.1 (MIT) | Smaller and simpler; same polling and hidden-tab defaults | Its docs don't say whether data is kept after a failed revalidation; weaker mutation story |
| | `fetch` + `setInterval` | No dependency | Overlap guard, abort, hidden-tab pause, unmount cleanup and "keep old data on error" all hand-written and tested |
| API types | **openapi-typescript 7.13.0** (MIT, peer TypeScript 5) | Types only, nothing in the bundle; field descriptions come along as comments | Its site says "maintenance mode" (stable, few new features) |
| | orval 8.52 · @hey-api/openapi-ts 0.99 (both MIT) | Generate whole clients (orval even TanStack Query hooks) | Lots of generated code to review for one endpoint; hey-api is pre-1.0 |
| Reaching the API | **Next.js `rewrites`** `/api/:path*` → `API_ORIGIN` | Same origin for the browser: no CORS, no backend change, the API stays on loopback | Needs a running Next server (no static export) |
| | CORS on FastAPI | Works without the Next server | Backend change; preflight requests; the API origin is in browser code |
| | Next route handler | Full control over timeouts and errors | Code we don't need yet |
| New York time | **`Intl.DateTimeFormat`** (`timeZone: "America/New_York"`, `hourCycle: "h23"`) | Built in; handles daylight saving time | `formatToParts` is verbose if needed |
| | @date-fns/tz 1.5 · date-fns-tz 3.2 · Temporal (`@js-temporal/polyfill` 0.5.1, ISC) | Nicer APIs | A dependency; date-fns-tz is unmaintained since 2024; Temporal works in our Node 26 but MDN still marks browser support "limited", and the polyfill is pre-1.0 |
| Freshness without a session | **Neutral text with the age**, no "Delayed" warning | Never wrong; "(17 h ago)" already shows staleness | No amber warning for a stalled feed during the session yet |
| | Guess the session on the client (Mon–Fri 9:30–16:00 ET) | Warning works on normal days | Wrong on about 10 holidays and the half days; market logic in the UI |
| | Add a session endpoint now | Correct | A backend change, outside this step |

## Decision

- **Proxy:** `next.config.ts` rewrites `/api/:path*` to `API_ORIGIN` (default `http://127.0.0.1:8000`). **Measured:** Next sends the destination's host (`127.0.0.1:8000`) as `Host` and the browser's (`127.0.0.1:3000`) as `X-Forwarded-Host`; the API's host guard checks `Host`, so proxied requests pass. With the backend stopped the proxy answers 500.
- **Types:** `pnpm api:types` runs openapi-typescript against the running API's `/openapi.json` and writes `src/lib/api/schema.d.ts`, which is **committed** (builds and CI don't need the backend) and excluded from Prettier and ESLint. Code imports `MarketOverview` and `Quote` from `src/lib/api/overview.ts`.
- **Polling:** TanStack Query. `useOverview()` polls every **15 s** (the API caches 10 s), retries once, pauses in hidden tabs. One `QueryClient` per tab in `Providers`, so the top line and the footer share one request per poll.
- **Time:** `Intl.DateTimeFormat`, through tested pure functions in `src/lib/display.ts`: `formatNumber` (null → "—", U+2212 minus), `formatAge`, `freshnessText` ("Prices as of 13:45:52 ET (9 s ago)", with the New York date when `as_of` is from an earlier day there), `notesLabel`. A shared 1-second clock (`useNow`, `useSyncExternalStore`) returns null during server rendering, so time text renders only in the browser (no hydration mismatch).
- **Freshness:** neutral text, no "Delayed" warning until the API serves the market session. Backend unreachable: "⚠ API unreachable", keeping the last data if there is any.
- **Notes:** a native HTML `popover` (Escape and click-outside built in); notes rendered as text, never HTML.
- **Tests:** Vitest for the display rules (written failing first). Playwright mocks every `/api/` call in the browser with **invented** fixture data typed by the generated types, and builds with `API_ORIGIN` on a closed port, so tests cannot reach the real API. No jsdom or React Testing Library yet: the logic is pure functions and Playwright covers rendering.

## Consequences

- No CORS anywhere, and the backend stays unchanged and on loopback.
- `schema.d.ts` can **drift** if a Pydantic model changes and nobody runs `pnpm api:types`. A fixture that no longer matches fails `pnpm typecheck`; step 12 adds a CI check that regenerates the file (openapi-typescript `--check`) and fails on a difference.
- Regenerating the types needs the backend running. It needs no keys (the API starts without them).
- `API_ORIGIN` is read when Next builds or starts, so changing it needs a rebuild for `next start`.
- A stalled feed during the session is not flagged in amber yet; the age in the freshness text is the signal. A later small step adds a session endpoint (Alpaca's market clock) and the "Delayed" / "Market closed" rule.
- A new runtime dependency (TanStack Query) in the client bundle.
