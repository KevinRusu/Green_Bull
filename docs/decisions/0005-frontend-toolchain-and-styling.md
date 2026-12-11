# 0005. Frontend toolchain: pnpm, Tailwind CSS v4 with our design tokens, Vitest and Playwright

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Step 8 builds the empty dashboard shell from [the layout design](../design/dashboard-layout.md) in `frontend/`. ARCHITECTURE.md §7 already fixes Next.js + React + TypeScript; the design's section 7 left the rest open. Facts that shaped the choices (versions from the npm registry, licences and behaviour from each project's own pages, 2026-12-10):

- **Next.js 16.5.1** (MIT), React 19.3.1 (MIT). `next lint` is gone in Next 16 (ESLint CLI instead). `next dev`/`next start` listen on **0.0.0.0** by default (`next dev --help`). create-next-app 16.5.1 wires Tailwind through `@tailwindcss/turbopack` and, with `--yes`, turns on `cacheComponents` and `partialPrefetching`.
- **TypeScript 7.0.2** exists (native port) but has no JavaScript compiler API; Next's support is experimental, and `eslint-config-next` 16.5.1 wants `typescript <6.1.0`.
- **Node:** this Mac ran 24.13 from the nodejs.org installer, shadowing Homebrew's 26. Next's Vitest guide asks for Node ≥ 24.15. Node 26 is the latest LTS (26.15.0, critical fixes for 30 months) and Vercel's default.
- The design needs 12 colour tokens + 7 heat bins, 6 type sizes (nothing below 11 px), one breakpoint (~1200 px), container queries in panels, and placement computed from a `{i, x, y, w, h}` array.
- The page will show Alpaca data from step 9, which is personal use only (ARCHITECTURE.md §5).

## Options considered

| Need | Options | Chosen, and why |
|---|---|---|
| Package manager | npm 11 (built in) · **pnpm 12.29** (MIT) · Bun · Yarn | **pnpm.** Dependency install scripts off unless listed in `allowBuilds`; new versions wait 1 day (`minimumReleaseAge`); strict `node_modules` (no undeclared imports). Cost: one global install. Note: npm 11.21 now also blocks install scripts by default (seen when installing pnpm), so the gap is mainly the release-age delay and strictness. |
| Styling and tokens | CSS Modules + `tokens.css` · **Tailwind CSS 4.3.5** (MIT) · CSS-in-JS | **Tailwind** (owner's pick). Tokens live in `@theme` and become both CSS variables and utilities; Next's docs and create-next-app default to it; most component kits assume it. Cost: class-name vocabulary, long class strings, a build-time scanner that cannot see class names built at runtime. CSS Modules was the design's lean: plain CSS, tokens 1:1, no tooling. |
| Fonts | **`next/font/google`** · `@fontsource` packages · committed font files | Downloaded at build time and served by our app, so browsers never contact Google. IBM Plex is OFL-1.1. Cost: builds need network. |
| Icons | **Inline SVG** · lucide-react 1.89 (ISC; Feather-derived icons MIT) | 5 icons (logo + rail); no dependency. Switch to lucide-react when icons multiply. |
| Unit tests | **Vitest 5.1.2** (MIT) · Jest · `node --test` | Next's documented path, fast, Jest-style API. Node environment only for now. |
| Browser tests | **Playwright 1.65.2** (Apache-2.0) · manual check only · pixel baselines | Automates this step's acceptance check. Geometry assertions, not pixel snapshots (fonts render differently on macOS and Linux CI). |
| Lint and format | **ESLint 10.16 + eslint-config-next 16.5.1 + Prettier 3.10.2** · Biome 2.6 (MIT/Apache-2.0) | Next's official rules; industry standard. Biome is one fast tool but has fewer rules. |
| Node | **26 LTS (Homebrew)** · installer copy updated to 24.24 · fnm/mise + `.node-version` | One Node on the machine, one update command; the old installer copy was removed. |
| TypeScript | **5.9.3** · 7.0.2 | What the Next ESLint config supports. |

## Decision

- **`frontend/`: Next.js 16.5.1, React 19.3.1, TypeScript 5.9.3, App Router, `src/` layout**, scaffolded with create-next-app 16.5.1 and trimmed.
- **pnpm 12.29** (`packageManager` field). `pnpm-workspace.yaml`: `engineStrict: true`, `allowBuilds` with `sharp` and `unrs-resolver` both `false` (they only check prebuilt binaries). No `minimumReleaseAgeExclude`: pnpm added one by itself when we asked for Playwright 1.66.0 (5 hours old); we removed it and took 1.65.2.
- **Node 26.x** in `engines`; pnpm refuses to install on another major.
- **Tailwind CSS 4.3.5 via `@tailwindcss/turbopack`**, tokens from design §5 in `@theme` in `src/app/globals.css`, with Tailwind's default colours, type sizes and breakpoints reset to `initial`: only our colour-blind-checked colours and our sizes exist. One breakpoint, `wide` = 75rem (1200 px). Shell sizes (§2) are plain CSS variables on `:root`.
- **Grid:** tested `placePanel(item)` (0-based `{x, y, w, h}` → `grid-column`/`grid-row`, throws `RangeError` on an item that does not fit) feeds CSS variables; Tailwind classes apply them only at `wide:`. Narrow screens get one column in array order. The `DASHBOARD_LAYOUT` array is kept in reading order (indices, next, today, sectors, news, global), which is DOM, keyboard and single-column order. A test checks it tiles 12 × 14 exactly.
- **Fonts:** IBM Plex Sans as one variable font (weights 100–700); IBM Plex Sans Condensed 500/600, not preloaded until step 9 uses it.
- **Tests:** `pnpm test` (Vitest, `src/**/*.test.ts`); `pnpm test:e2e` (Playwright, Chromium, against `next build && next start` on port 3100): no page scroll at 1440×790, every panel's box matches the layout array at 1440 and 1200 px, one column at 1199 px. Screenshots go to `test-results/` (git-ignored).
- **Lint and format:** ESLint (Next core-web-vitals + TypeScript configs, then `eslint-config-prettier`), Prettier with `prettier-plugin-tailwindcss` 0.8.1 (sorts classes).
- **Next config:** `dev` and `start` bound to `127.0.0.1`; create-next-app's `cacheComponents` and `partialPrefetching` removed (they change server-side data caching, so step 9 decides them with data fetching); `agentRules: false` and `experimental.agentUpgrade: false`, so Next does not write an `AGENTS.md` of instructions for AI agents (ours live in `CLAUDE.md`; Next's version-matched docs remain in `node_modules/next/dist/docs/`).
- **Rail:** Forecasting, Trading and Settings show as disabled items with a "coming later" tooltip; no placeholder routes.

## Consequences

- Tokens change in one place, and a stray `bg-green-500` or `text-sm` does not build. Arbitrary values like `text-[13px]` still can, so review watches for them.
- **Class names must appear whole in the source.** `bg-heat-${bin}` produces no CSS; step 9's heat bins need a tested lookup of full class names.
- The loopback binding is in place before step 9 proxies the API, so Alpaca data cannot leak to the local network through the Next server.
- ESLint 10 triggers a peer warning: `eslint-plugin-import`, `-react` and `-jsx-a11y` (inside `eslint-config-next`) still declare ESLint ≤ 9. Lint runs clean; if a plugin breaks, pin ESLint 9.
- New machines need `npm i -g pnpm` and `pnpm exec playwright install chromium` (a browser download into `~/Library/Caches/ms-playwright`, outside the repo). CI (step 12) needs a pnpm setup step; `actions/setup-node` can read the Node version from `package.json`.
- When Node 27 ships (April 2027), `brew upgrade` will move to it before it is LTS; `engineStrict` makes installs fail loudly, and `node@26` pins the old line.
- Builds download fonts, so they need network access.
- Next.js collects anonymous telemetry by default; unchanged (`pnpm exec next telemetry disable` turns it off per machine).
- Not decided here: data fetching and polling (step 9), jsdom + React Testing Library (step 9), react-grid-layout (later).
