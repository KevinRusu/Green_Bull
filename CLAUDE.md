# CLAUDE.md

Green Bull: a markets dashboard → volatility forecasting → paper trading. Read @docs/ARCHITECTURE.md for scope, decisions and the build order.

## How we work
- **One small feature at a time**, touching as few files as possible. Propose the step, build it, explain the key decisions briefly, then **stop for review** before the next step.
- AI writes most of the code; the owner reviews every change. Prefer clear, explainable code over clever code.
- Before a new feature: a short plan (files touched, libraries, open questions). Ask when a choice is the owner's to make.
- Record significant technical choices as short decision records in `docs/decisions/`, and log them in the ARCHITECTURE.md decision log.
- **Never run `git commit` or `git push`.** The owner commits. Suggest a commit message instead.
- **Explain with trade-offs.** When a tool, library or engineering idea comes up, give its pros, cons and the alternatives, not just the pick. The owner is learning software engineering, finance, economics, algorithmic trading and research.
- **Test first for logic** (settings, return and volatility maths, backtester): write a failing test, then the code. No forced tests for exploratory notebooks.

## Branching (GitHub flow)
- One branch per roadmap step, named `step-NN-short-name`. Never work directly on `main`.
- The owner creates the branch, commits, pushes and merges (squash merge by default). Claude suggests the branch name at the start of a step and a PR description at the end.

## Definition of done (every step)
1. Tests pass (where the step has logic).
2. The roadmap box in ARCHITECTURE.md is ticked.
3. A decision record in `docs/decisions/` plus a decision-log row, if we made a significant technical choice.
4. Any README or ARCHITECTURE.md text that is now wrong is fixed. Generate reference docs from code (FastAPI `/docs`, `.env.example`) instead of hand-writing them.
5. At the end of a build day, on request ("wrap up"): draft `docs/devlog/YYYY-MM-DD.md` (what we did, tools chosen and why, trade-offs, what was learned, open questions, next step).

## Hard rules (security and licensing)
- Secrets only in `.env` (git-ignored). Add new keys to `.env.example` with empty values.
- Never write account IDs, credentials, positions or anything from a real-money account into the repo.
- Broker code connects to **paper** accounts only (Alpaca paper; IBKR paper port 7497/4002).
- Never commit market data or licensed news text (`data/` is git-ignored). The public site shows only data allowed for public display (see ARCHITECTURE.md §5).
- Verify API prices, limits and terms on the vendor's own pages; don't rely on memory.
