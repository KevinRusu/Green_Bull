import type {
  MarketOverview,
  MarketSession,
  Quote,
  SectorQuote,
} from "../../src/lib/api/overview";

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

/**
 * A heat-grid quote with an EXACT change %, so the tests can aim at bin
 * boundaries (design section 5). Stocks carry their ticker as name, as the API
 * does. `source` null is a symbol with no data at all.
 */
function cell(
  symbol: string,
  changePct: number | null,
  source: Quote["price_source"] = "live",
): Quote {
  if (source === null) return { ...noPrice, symbol, name: symbol };
  const previous = 100;
  const price =
    changePct === null
      ? previous
      : Math.round(previous * (1 + changePct / 100) * 100) / 100;
  const stored = closes(
    previous,
    1,
    source === "live" ? 30 : 29,
    source === "live" ? LAST_CLOSE_DATE : "2026-12-08",
  );
  return {
    symbol,
    name: symbol,
    price,
    price_source: source,
    price_time: source === "live" ? FIXTURE_AS_OF : null,
    previous_close: changePct === null ? null : previous,
    change:
      changePct === null ? null : Math.round((price - previous) * 100) / 100,
    change_pct: changePct,
    history:
      source === "live"
        ? stored
        : [...stored, { date: LAST_CLOSE_DATE, close: price }],
  };
}

const sector = (etf: Quote, stocks: Quote[]): SectorQuote => ({
  ...etf,
  stocks,
});

/**
 * The 11 sectors in GICS order with their watchlist stocks. Every change % is
 * INVENTED and chosen for the tests: all 7 bins, every boundary (±¼, ±1, ±2),
 * values that round onto a boundary (0.249, 1.996, −0.004), last_close and
 * no-data cells, a live price without a change, and the widest text
 * (BRK.B −12.34 %).
 */
const SECTORS: SectorQuote[] = [
  sector(quote("XLK", "Information Technology", 250.0, 248.0), [
    cell("AAPL", 2),
    cell("MSFT", 1),
    cell("NVDA", 0.25),
    cell("AVGO", 3.1),
    cell("AMD", 0.6),
  ]),
  sector({ ...cell("XLC", -0.25), name: "Communication Services" }, [
    cell("META", -1),
    cell("GOOGL", -2),
    cell("APP", 0),
    cell("DIS", 0.1),
    cell("TTWO", -0.004),
  ]),
  sector({ ...cell("XLY", 0.249), name: "Consumer Discretionary" }, [
    cell("AMZN", 1.996),
    cell("TSLA", -0.6),
    cell("HD", 0.244),
    cell("MCD", 1.5),
    cell("TJX", -1.5),
  ]),
  sector({ ...cell("XLP", -0.5, "last_close"), name: "Consumer Staples" }, [
    cell("WMT", 1.2, "last_close"),
    cell("COST", 0.3),
    cell("PG", -0.3),
    cell("KO", 0.05),
    cell("PM", null, null),
  ]),
  sector({ ...cell("XLV", 0.4), name: "Health Care" }, [
    cell("LLY", 2.5),
    cell("JNJ", -0.2),
    cell("ABBV", 0.9),
    cell("MRK", -0.9),
    cell("UNH", -3.2),
  ]),
  sector({ ...cell("XLF", null), name: "Financials" }, [
    cell("BRK.B", -12.34),
    cell("JPM", 0.7),
    cell("V", 0.2),
    cell("MA", -0.7),
    cell("BAC", 1.1),
  ]),
  sector({ ...cell("XLE", -1.3), name: "Energy" }, [
    cell("XOM", -2.4),
    cell("CVX", -1.9),
    cell("COP", -1.1),
    cell("WMB", 0.3),
    cell("PSX", -0.4),
  ]),
  sector({ ...cell("XLI", 0.5), name: "Industrials" }, [
    cell("GE", 1.8),
    cell("RTX", 0.1),
    cell("CAT", 0.8),
    cell("GEV", 4.2),
    cell("UNP", -0.1),
  ]),
  sector({ ...cell("XLB", -0.3), name: "Materials" }, [
    cell("LIN", 0.2),
    cell("NEM", -2.6),
    cell("VMC", 0.4),
    cell("ECL", -0.5),
    cell("SHW", 1.4),
  ]),
  sector({ ...cell("XLU", 0.2), name: "Utilities" }, [
    cell("NEE", 0.6),
    cell("SO", -0.1),
    cell("DUK", 0.3),
    cell("CEG", 2.1),
    cell("AEP", -0.2),
  ]),
  sector(noPrice, [
    cell("WELL", 0.5),
    cell("PLD", -1.2),
    cell("EQIX", 0.9),
    cell("AMT", -0.3),
    cell("PSA", 0),
  ]),
];

/** Invented: Thursday 10 Dec 2026, open since 09:30 ET, closes 16:00 ET (21:00Z). */
export const SESSION_OPEN: MarketSession = {
  is_open: true,
  next_open: "2026-12-11T14:30:00Z",
  next_close: "2026-12-10T21:00:00Z",
  opened_at: "2026-12-10T14:30:00Z",
  as_of: "2026-12-10T18:46:00Z",
};

/** Invented: Friday 11 Dec 2026 after the close; next open Monday 09:30 ET. */
export const SESSION_WEEKEND: MarketSession = {
  is_open: false,
  next_open: "2026-12-14T14:30:00Z",
  next_close: "2026-12-14T21:00:00Z",
  opened_at: null,
  as_of: "2026-12-11T22:00:00Z",
};

/** Invented half day: Friday 27 Nov 2026, closes early at 13:00 ET (18:00Z). */
export const SESSION_HALF_DAY: MarketSession = {
  is_open: true,
  next_open: "2026-11-30T14:30:00Z",
  next_close: "2026-11-27T18:00:00Z",
  opened_at: "2026-11-27T14:30:00Z",
  as_of: "2026-11-27T17:30:00Z",
};

export const OVERVIEW: MarketOverview = {
  generated_at: "2026-12-10T18:46:00Z",
  as_of: FIXTURE_AS_OF,
  session: SESSION_OPEN,
  data_source: "Test fixture: invented numbers, not market data.",
  notes: ["No stored history for: XLRE, PM.", "No price for: XLRE, PM."],
  indices: [
    quote("SPY", "S&P 500", 500.0, 498.0),
    quote("DIA", "Dow Jones Industrial Average", 400.0, 401.0),
    quote("QQQ", "Nasdaq-100", 450.0, 450.0),
    lastCloseQuote("IWM", "Russell 2000", 199.0, 200.0),
  ],
  sectors: SECTORS,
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
