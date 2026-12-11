/**
 * The dashboard's panels and where they sit (docs/design/dashboard-layout.md, section 3).
 */
import type { LayoutItem } from "./grid";

export type PanelId =
  "indices" | "sectors" | "global" | "next" | "today" | "news";

/** Rows of 40 px in the 12-column grid: 14 rows fit a 1440×790 viewport. */
export const DASHBOARD_ROWS = 14;

/**
 * Positions are explicit, so on a wide screen the array order does not move anything.
 * The order is the reading order instead: DOM order, keyboard order and the
 * single-column order below about 1200 px (indices, next, today, sectors, news, global).
 */
export const DASHBOARD_LAYOUT: readonly LayoutItem<PanelId>[] = [
  { i: "indices", x: 0, y: 0, w: 12, h: 2 },
  { i: "next", x: 8, y: 2, w: 4, h: 2 },
  { i: "today", x: 8, y: 4, w: 4, h: 4 },
  { i: "sectors", x: 0, y: 2, w: 8, h: 9 },
  { i: "news", x: 8, y: 8, w: 4, h: 6 },
  { i: "global", x: 0, y: 11, w: 8, h: 3 },
];

export type PanelInfo = {
  title: string;
  /** What the panel will show, for its empty state. */
  placeholder: string;
  /** The roadmap step that fills the panel (ARCHITECTURE.md §2), such as "9b", or null if none yet. */
  roadmapStep: string | null;
};

export const PANELS: Record<PanelId, PanelInfo> = {
  indices: {
    title: "Major indices",
    placeholder:
      "S&P 500, Dow, Nasdaq-100 and Russell 2000 (ETF proxies) plus VIX, each with a 30-day sparkline.",
    roadmapStep: "9b",
  },
  sectors: {
    title: "Sectors and their largest stocks",
    placeholder:
      "Heat grid: the 11 GICS sectors, each with its sector ETF and 5 largest stocks.",
    roadmapStep: "9c",
  },
  global: {
    title: "Global context",
    placeholder: "Regions, FX, rates and commodities.",
    roadmapStep: null,
  },
  next: {
    title: "Next high-importance event",
    placeholder: "Countdown to the next high-tier event.",
    roadmapStep: "11",
  },
  today: {
    title: "Today",
    placeholder: "Today's agenda in New York time, with actual and consensus.",
    roadmapStep: "11",
  },
  news: {
    title: "News",
    placeholder: "Headlines, newest first, with source and tickers.",
    roadmapStep: "10",
  },
};
