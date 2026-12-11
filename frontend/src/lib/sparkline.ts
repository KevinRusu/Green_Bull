/**
 * Sparkline: which values it draws and where they sit in an SVG box
 * (docs/design/dashboard-layout.md, section 4). Pure functions, so every edge case
 * is tested without a browser; the <Sparkline> component only draws the result.
 */
import type { Quote } from "./api/overview";
import { nyDateKey } from "./display";

/**
 * The values to draw: the stored closes (oldest first), with the live price as the
 * newest point. One point per New York trading day:
 *
 * - live price from a later day than the last close → appended (the usual case);
 * - live price from the same day (a sync after the close already stored today's
 *   bar) → replaces that close, so the line ends at the price the tile shows;
 * - live price from an earlier day, `last_close` (the price IS the last close)
 *   or no price → the closes alone.
 */
export function sparklineValues(
  quote: Pick<Quote, "price" | "price_source" | "price_time" | "history">,
): number[] {
  const closes = quote.history.map((point) => point.close);
  if (
    quote.price_source !== "live" ||
    quote.price === null ||
    quote.price_time === null
  ) {
    return closes;
  }
  const lastDate = quote.history.at(-1)?.date;
  const liveDate = nyDateKey(new Date(quote.price_time));
  // "YYYY-MM-DD" strings sort like dates.
  if (lastDate === undefined || liveDate > lastDate) {
    return [...closes, quote.price];
  }
  if (liveDate === lastDate) {
    return [...closes.slice(0, -1), quote.price];
  }
  return closes;
}

export type SparklineGeometry = {
  /** SVG path data ("M x,y L x,y …"); empty for a single point. */
  path: string;
  /** Where the newest point sits: the end dot that carries today's direction. */
  end: { x: number; y: number };
};

/** Two decimals keep the path short; finer detail is invisible at sparkline size. */
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Values → coordinates in a `width` × `height` box, keeping `pad` free on every
 * side so the stroke and the end dot are not clipped.
 *
 * x: evenly spaced, oldest at the left. y: scaled to the values' own min–max, so
 * the line shows the shape of the month, not its size (SVG y grows downward, so
 * the highest value gets the smallest y). All-equal values have no range: the line
 * runs through the middle. One value: no line, just the end dot at the right edge.
 * Null for no values.
 */
export function sparklineGeometry(
  values: readonly number[],
  width: number,
  height: number,
  pad = 0,
): SparklineGeometry | null {
  const innerWidth = width - 2 * pad;
  const innerHeight = height - 2 * pad;
  if (innerWidth <= 0 || innerHeight <= 0) {
    throw new RangeError(
      `Sparkline box ${width}×${height} has no room inside a padding of ${pad}`,
    );
  }
  if (values.length === 0) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const step = values.length > 1 ? innerWidth / (values.length - 1) : 0;

  const points = values.map((value, i) => ({
    x: round(values.length > 1 ? pad + i * step : width - pad),
    y: round(
      range === 0 ? height / 2 : pad + ((max - value) / range) * innerHeight,
    ),
  }));

  const path =
    points.length > 1
      ? points.map(({ x, y }, i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ")
      : "";
  return { path, end: points[points.length - 1] };
}
