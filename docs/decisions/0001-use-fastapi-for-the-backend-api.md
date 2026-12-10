# 0001. Use FastAPI for the backend API

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The backend has two jobs: scheduled ingestion scripts that fetch and store market data, and a small read-only JSON API that feeds the Next.js dashboard. Most of the project's value is Python data work: `alpaca-py`, pandas, `statsmodels`, `arch`, scikit-learn, and later `ib_async` for the broker. The frontend is a separate TypeScript app, so the API does not render pages.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **FastAPI** | Type hints become validation (pydantic) and automatic API docs. Async support. Same language as the data and ML code. | No admin panel, auth or ORM built in. We choose the project structure ourselves. Younger than Django and Flask. |
| Django | Batteries included (ORM, admin, auth, migrations). Very mature, huge ecosystem. | Built around database models and CRUD apps. We would mostly bypass the ORM and admin, since our data is time series and DataFrames. |
| Flask | Minimal, simple, widely known. | Validation, typing and API docs need extra packages that FastAPI includes. |
| Node (Express, Fastify, NestJS) | One language across the stack with Next.js. Strong with many concurrent connections. | Data, ML and broker libraries are in Python, so we would run two backends or bridge between them. |

## Decision

Use **FastAPI** (served by uvicorn). The deciding factor is that the project's weight is Python data work, and FastAPI adds the least friction on top of it.

## Consequences

- API documentation is generated for free at `/docs`, so we do not write endpoint reference by hand.
- `pydantic` becomes a core dependency, which we also use for settings (`pydantic-settings`).
- **Pitfall to remember:** an `async def` endpoint that does blocking work (for example heavy pandas code) freezes the event loop. Use a plain `def` endpoint for blocking work; FastAPI runs it in a thread pool.
- We build auth, admin tooling and structure ourselves if we ever need them.
- Revisit if the API grows into a full CRUD application with users and permissions. Django would then be worth a second look.
