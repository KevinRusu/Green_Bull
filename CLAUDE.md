# CLAUDE.md

Green Bull: a markets dashboard → volatility forecasting → paper trading. Read @docs/ARCHITECTURE.md for scope, decisions and the build order.

## How we work
- **One small feature at a time**, touching as few files as possible. Propose the step, build it, explain the key decisions briefly, then **stop for review** before the next step.
- AI writes most of the code; the owner reviews every change. Prefer clear, explainable code over clever code.
- Before a new feature: a short plan (files touched, libraries, open questions). Ask when a choice is the owner's to make.
- Record significant technical choices as short decision records in `docs/decisions/`, and log them in the ARCHITECTURE.md decision log.
- **Never run `git commit` or `git push`.** The owner commits. Suggest a commit message instead.

## Hard rules (security and licensing)
- Secrets only in `.env` (git-ignored). Add new keys to `.env.example` with empty values.
- Never write account IDs, credentials, positions or anything from a real-money account into the repo.
- Broker code connects to **paper** accounts only (Alpaca paper; IBKR paper port 7497/4002).
- Never commit market data or licensed news text (`data/` is git-ignored). The public site shows only data allowed for public display (see ARCHITECTURE.md §5).
- Verify API prices, limits and terms on the vendor's own pages; don't rely on memory.
