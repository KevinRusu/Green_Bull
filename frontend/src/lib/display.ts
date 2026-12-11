/**
 * Display rules: API values → the text on screen (docs/design/dashboard-layout.md,
 * section 4). Pure functions, so they are tested without a browser.
 *
 * Times arrive from the API as UTC ISO strings and are converted to New York
 * time only here, at the last moment, with the built-in Intl API (ADR 0006).
 */

import type { Quote } from "./api/overview";

const DASH = "—";
const MINUS = "−"; // the real minus sign: as wide as "+", so columns line up

/** A number with fixed decimals and thousands separators; null → "—" (never 0.00). */
export function formatNumber(value: number | null, decimals = 2): string {
  if (value === null) return DASH;
  const text = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // Compare the rounded text, not the value: −0.001 rounds to "0.00", which gets no sign.
  const isZero = Number(text.replace(/,/g, "")) === 0;
  return value < 0 && !isZero ? MINUS + text : text;
}

/** An age in milliseconds as one rounded-down unit: "9 s", "4 min", "17 h", "2 d". */
export function formatAge(ms: number): string {
  // A browser clock slightly behind the server gives a negative age: show 0.
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

// Formatters are costly to build and safe to reuse, so build them once.
// hourCycle "h23" gives 00–23; `hour12: false` would override it, so it is not set.
const NY = "America/New_York";
const nyTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: NY,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const nyDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: NY,
  day: "numeric",
  month: "short",
});
const nyDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: NY,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}); // en-CA formats as YYYY-MM-DD: an easy key to compare calendar days

/**
 * A moment's calendar day in New York as "YYYY-MM-DD": the same shape as the API's
 * history dates, so the two compare as plain strings.
 */
export function nyDateKey(time: Date): string {
  return nyDate.format(time);
}

/**
 * The top line's freshness text, from the overview's `as_of` (the newest trade
 * time, not when the server answered). Adds the New York date when `as_of`
 * is from an earlier day there, for example on a Monday morning.
 */
export function freshnessText(asOf: string | null, now: Date): string {
  if (asOf === null) return `Prices as of ${DASH}`;
  const time = new Date(asOf);
  const sameDay = nyDate.format(time) === nyDate.format(now);
  const when = sameDay
    ? nyTime.format(time)
    : `${nyDay.format(time)} ${nyTime.format(time)}`;
  const age = formatAge(now.getTime() - time.getTime());
  return `Prices as of ${when} ET (${age} ago)`;
}

/** The label of the top-line notes button, or null when there is nothing to show. */
export function notesLabel(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? "1 data note" : `${count} data notes`;
}

/** The direction of a change: drives the arrow, the text colour and the sparkline's end dot. */
export type Tone = "up" | "down" | "flat" | "none";

/**
 * A change in percent as "▲ +0.62 %", "▼ −0.37 %" or "◆ ±0.00 %"; null → "—".
 *
 * Sign, arrow and colour (the tone) all repeat the direction, so it reads without
 * colour (design section 4). Flat is decided on the ROUNDED text, as in
 * formatNumber: −0.004 prints "0.00", so it must not get a red ▼.
 */
export function changeText(changePct: number | null): {
  text: string;
  tone: Tone;
} {
  const signed = signedPctText(changePct);
  if (changePct === null) return { text: signed, tone: "none" };
  if (printedPct(changePct) === 0) return { text: `◆ ${signed}`, tone: "flat" };
  return changePct > 0
    ? { text: `▲ ${signed}`, tone: "up" }
    : { text: `▼ ${signed}`, tone: "down" };
}

/**
 * A change in percent as it is printed, back as a number: rounded to 2 decimals,
 * with the same rounding as the text (0.249 → 0.25; −0.004 → 0).
 *
 * Shared by changeText and the heat grid's bins, so a cell's colour is decided by
 * the very number the cell shows: two cells that both print "+0.25 %" can never
 * get different colours.
 */
export function printedPct(changePct: number): number {
  const magnitude = Number(formatNumber(Math.abs(changePct)).replace(/,/g, ""));
  return changePct < 0 && magnitude !== 0 ? -magnitude : magnitude;
}

/** A change in percent without an arrow: "+0.62 %", "−0.37 %", "±0.00 %"; null → "—". */
export function signedPctText(changePct: number | null): string {
  if (changePct === null) return DASH;
  const digits = formatNumber(Math.abs(changePct)); // unsigned, rounded
  const printed = printedPct(changePct);
  if (printed === 0) return `±${digits} %`;
  return printed > 0 ? `+${digits} %` : `${MINUS}${digits} %`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * The tag on a `last_close` price: "Close 9 Dec", the date of the newest stored
 * close; null without history.
 *
 * The date is read from the "YYYY-MM-DD" text itself. `new Date("2026-12-09")`
 * would mean UTC midnight, which is still 8 Dec in New York.
 */
export function closeTag(history: Quote["history"]): string | null {
  const last = history.at(-1);
  if (last === undefined) return null;
  const [, month, day] = last.date.split("-").map(Number);
  return `Close ${day} ${MONTHS[month - 1]}`;
}

/**
 * How a quote's price is shown (design section 4):
 * - "live": normal ink;
 * - "last_close": secondary ink (`dimmed`) plus a "Close 9 Dec" tag;
 * - null: "—". The source decides, so a stray number without a source is not shown.
 */
export function priceDisplay(
  quote: Pick<Quote, "price" | "price_source" | "history">,
): { text: string; dimmed: boolean; tag: string | null } {
  if (quote.price_source === null || quote.price === null) {
    return { text: DASH, dimmed: false, tag: null };
  }
  if (quote.price_source === "last_close") {
    return {
      text: formatNumber(quote.price),
      dimmed: true,
      tag: closeTag(quote.history),
    };
  }
  return { text: formatNumber(quote.price), dimmed: false, tag: null };
}
