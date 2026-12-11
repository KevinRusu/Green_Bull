/**
 * Heat-grid display rules: a quote's change % → a colour bin and the cell's text
 * (docs/design/dashboard-layout.md, sections 4 and 5). Pure functions, tested
 * without a browser.
 */

import type { Quote } from "./api/overview";
import { closeTag, printedPct, signedPctText } from "./display";

/** The 7 change bins of the design, diverging around grey, plus "no data". */
export const HEAT_BINS = [
  "down-3",
  "down-2",
  "down-1",
  "flat",
  "up-1",
  "up-2",
  "up-3",
  "none",
] as const;
export type HeatBin = (typeof HEAT_BINS)[number];

/**
 * The bin of a change in percent:
 *
 *   ≤ −2 | −2 to −1 | −1 to −¼ |  ±¼  | ¼ to 1 | 1 to 2 | ≥ 2
 *  down-3  down-2     down-1    flat    up-1     up-2    up-3
 *
 * - A value exactly on a boundary goes to the STRONGER bin: −2 and 2 to the
 *   outer bins (as the design's "≤ −2 / ≥ 2" says), and the same rule at 1 and
 *   ¼, so flat means "less than a quarter percent either way".
 * - Decided by size, so a loss and the same-sized gain are equally strong.
 * - Decided on the value as printed (2 decimals, printedPct): 0.249 prints
 *   "+0.25 %" and is coloured as +0.25.
 */
export function heatBin(changePct: number | null): HeatBin {
  if (changePct === null) return "none";
  const value = printedPct(changePct);
  const size = Math.abs(value);
  if (size < 0.25) return "flat";
  const step = size >= 2 ? 3 : size >= 1 ? 2 : 1;
  return `${value > 0 ? "up" : "down"}-${step}` as HeatBin;
}

/** The cell's change: signed, no arrow ("+0.62 %", "−0.37 %", "±0.00 %", "—"). */
export function heatChangeText(changePct: number | null): string {
  return signedPctText(changePct);
}

/**
 * Whole Tailwind class names per bin (ADR 0005: names built at runtime, like
 * `bg-heat-${bin}`, produce no CSS). Labels follow the design table: dark ink on
 * the two brightest fills, white on the others.
 *
 * Every cell has a 1 px border so all cells are the same size: transparent on a
 * filled cell, dashed on "no data", which has no fill. So a missing value never
 * looks like a flat (grey) one.
 */
export const HEAT_CLASS: Record<HeatBin, { fill: string; label: string }> = {
  "down-3": {
    fill: "bg-heat-down-3 border-transparent",
    label: "text-heat-label-dark",
  },
  "down-2": { fill: "bg-heat-down-2 border-transparent", label: "text-white" },
  "down-1": { fill: "bg-heat-down-1 border-transparent", label: "text-white" },
  flat: { fill: "bg-heat-flat border-transparent", label: "text-white" },
  "up-1": { fill: "bg-heat-up-1 border-transparent", label: "text-white" },
  "up-2": { fill: "bg-heat-up-2 border-transparent", label: "text-white" },
  "up-3": {
    fill: "bg-heat-up-3 border-transparent",
    label: "text-heat-label-dark",
  },
  none: { fill: "border-dashed border-ink-3", label: "text-ink-2" },
};

/**
 * Everything one heat cell shows:
 * - `bin` and `text` from the change; the price source decides first, so a stray
 *   change without a source is not shown (as in priceDisplay);
 * - `staleTag`: "Close 9 Dec" when the value is the last stored close, not live.
 *   The cell keeps its fill and label colour (both contrast-checked) and adds a
 *   small corner mark; the tag goes in the tooltip and the accessible label;
 * - `label`: the cell read as one phrase, for screen readers and the tooltip.
 */
export function heatCell(
  quote: Pick<Quote, "symbol" | "price_source" | "change_pct" | "history">,
): { bin: HeatBin; text: string; staleTag: string | null; label: string } {
  const { symbol } = quote;
  if (quote.price_source === null) {
    return {
      bin: "none",
      text: "—",
      staleTag: null,
      label: `${symbol} no data`,
    };
  }
  if (quote.change_pct === null) {
    return {
      bin: "none",
      text: "—",
      staleTag: null,
      label: `${symbol} no change`,
    };
  }
  const text = heatChangeText(quote.change_pct);
  const staleTag =
    quote.price_source === "last_close" ? closeTag(quote.history) : null;
  return {
    bin: heatBin(quote.change_pct),
    text,
    staleTag,
    label: staleTag ? `${symbol} ${text}, ${staleTag}` : `${symbol} ${text}`,
  };
}
