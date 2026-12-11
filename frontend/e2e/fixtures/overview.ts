import type { MarketOverview, Quote } from "../../src/lib/api/overview";

/**
 * An INVENTED market overview for browser tests. Every price, time and note here
 * is made up: tests must never call the real API or show Alpaca data
 * (ARCHITECTURE.md §5). Typed with the generated API types, so a change to the
 * backend's response shape breaks this file at `pnpm typecheck`.
 */

// 2026-12-10 13:45:52 New York time (EST, UTC−5).
export const FIXTURE_AS_OF = "2026-12-10T18:45:52Z";
/** The browser clock in tests: 9 s after FIXTURE_AS_OF. */
export const FIXTURE_NOW = new Date("2026-12-10T18:46:01Z");

function quote(
  symbol: string,
  name: string,
  price: number,
  previousClose: number,
): Quote {
  const change = Math.round((price - previousClose) * 100) / 100;
  return {
    symbol,
    name,
    price,
    price_source: "live",
    price_time: FIXTURE_AS_OF,
    previous_close: previousClose,
    change,
    change_pct: Math.round((change / previousClose) * 10_000) / 100,
    history: [
      { date: "2026-12-08", close: previousClose - 1 },
      { date: "2026-12-09", close: previousClose },
    ],
  };
}

const noPrice: Quote = {
  symbol: "XLRE",
  name: "Real Estate",
  price: null,
  price_source: null,
  price_time: null,
  previous_close: null,
  change: null,
  change_pct: null,
  history: [],
};

export const OVERVIEW: MarketOverview = {
  generated_at: "2026-12-10T18:46:00Z",
  as_of: FIXTURE_AS_OF,
  data_source: "Test fixture: invented numbers, not market data.",
  notes: ["No stored history for: XLRE.", "No price for: XLRE."],
  indices: [
    quote("SPY", "S&P 500", 500.0, 498.0),
    quote("DIA", "Dow Jones Industrial Average", 400.0, 401.0),
    quote("QQQ", "Nasdaq-100", 450.0, 450.0),
    quote("IWM", "Russell 2000", 200.0, 199.0),
  ],
  sectors: [quote("XLK", "Information Technology", 250.0, 248.0), noPrice],
};

export const OVERVIEW_WITHOUT_NOTES: MarketOverview = {
  ...OVERVIEW,
  notes: [],
};
