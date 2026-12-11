import { useQuery } from "@tanstack/react-query";
import type { components } from "./schema";

/** The response of GET /api/market/overview, generated from the backend (`pnpm api:types`). */
export type MarketOverview = components["schemas"]["MarketOverview"];
export type Quote = components["schemas"]["Quote"];
/** A sector ETF's quote plus its largest stocks: one row of the heat grid. */
export type SectorQuote = components["schemas"]["SectorQuote"];
/** The US equity market session from the broker's clock; null in the overview when unknown. */
export type MarketSession = components["schemas"]["MarketSession"];

/**
 * How often the dashboard asks for new prices. The API caches snapshots for 10 s
 * (ADR 0004), so every 15 s poll gets data no older than 10 s, and any number of
 * open tabs still share one fetch: at most 6 a minute, each 2 Alpaca calls for
 * the 70 symbols (batches of 50, ADR 0002).
 */
export const OVERVIEW_POLL_MS = 15_000;

/** Same origin: next.config.ts forwards /api/* to the FastAPI backend. */
export const OVERVIEW_URL = "/api/market/overview";

export async function fetchOverview(
  signal?: AbortSignal,
): Promise<MarketOverview> {
  const response = await fetch(OVERVIEW_URL, { signal, cache: "no-store" });
  if (!response.ok) {
    // With the backend stopped, the Next proxy answers 500.
    throw new Error(`Market overview: HTTP ${response.status}`);
  }
  return (await response.json()) as MarketOverview;
}

/**
 * Poll the market overview.
 *
 * - `data` keeps the last good response while a refetch runs and after it fails,
 *   so numbers never flash away (design section 4, "Refetch").
 * - Every component that calls this shares one cache entry: the top line and the
 *   footer together make one request per poll.
 * - Polling pauses while the tab is hidden (TanStack Query's default) and refetches
 *   when it becomes visible again.
 */
export function useOverview() {
  return useQuery({
    queryKey: ["market", "overview"],
    queryFn: ({ signal }) => fetchOverview(signal),
    refetchInterval: OVERVIEW_POLL_MS,
    // One quick retry, not three: the next poll is only 15 s away anyway,
    // and the "API unreachable" warning should not wait for a long back-off.
    retry: 1,
  });
}
