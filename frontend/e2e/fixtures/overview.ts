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

type ClosePoint = Quote["history"][number];

/** The newest stored close in the fixture: Wednesday 9 Dec 2026. */
const LAST_CLOSE_DATE = "2026-12-09";

/**
 * `count` invented daily closes, oldest first, on weekdays up to `end` and ending
 * exactly at `last`: two slow waves of about ±`wiggle` around it, so every
 * sparkline has an uneven, price-like shape (no real prices, no holidays).
 */
function closes(
  last: number,
  wiggle: number,
  count = 30,
  end = LAST_CLOSE_DATE,
): ClosePoint[] {
  const dates: string[] = [];
  const day = new Date(`${end}T12:00:00Z`);
  while (dates.length < count) {
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      dates.unshift(day.toISOString().slice(0, 10));
    }
    day.setUTCDate(day.getUTCDate() - 1);
  }
  const shape = (i: number) =>
    wiggle * (Math.sin(i * 0.31) + 0.5 * Math.sin(i * 1.7));
  return dates.map((date, i) => ({
    date,
    close: Math.round((last + shape(i) - shape(count - 1)) * 100) / 100,
  }));
}

const pct = (change: number, base: number) =>
  Math.round((change / base) * 10_000) / 100;

/** A quote with a live (IEX) price from FIXTURE_AS_OF, a day after the last close. */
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
    change_pct: pct(change, previousClose),
    history: closes(previousClose, previousClose * 0.01),
  };
}

/**
 * A quote without a live price: the API falls back to the newest stored close and
 * the change between the last two closes (design section 4, "last_close").
 */
function lastCloseQuote(
  symbol: string,
  name: string,
  last: number,
  before: number,
): Quote {
  const history = [
    ...closes(before, before * 0.01, 29, "2026-12-08"), // Tuesday
    { date: LAST_CLOSE_DATE, close: last },
  ];
  const change = Math.round((last - before) * 100) / 100;
  return {
    symbol,
    name,
    price: last,
    price_source: "last_close",
    price_time: null,
    previous_close: before,
    change,
    change_pct: pct(change, before),
    history,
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
    lastCloseQuote("IWM", "Russell 2000", 199.0, 200.0),
  ],
  sectors: [quote("XLK", "Information Technology", 250.0, 248.0), noPrice],
};

export const OVERVIEW_WITHOUT_NOTES: MarketOverview = {
  ...OVERVIEW,
  notes: [],
};

/** The S&P 500 tile without any price or history (design section 4, "price_source: null"). */
export const OVERVIEW_NO_PRICE: MarketOverview = {
  ...OVERVIEW,
  indices: [
    { ...noPrice, symbol: "SPY", name: "S&P 500" },
    ...OVERVIEW.indices.slice(1),
  ],
};
