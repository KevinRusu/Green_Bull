/**
 * Display rules: API values → the text on screen (docs/design/dashboard-layout.md,
 * section 4). Pure functions, so they are tested without a browser.
 *
 * Times arrive from the API as UTC ISO strings and are converted to New York
 * time only here, at the last moment, with the built-in Intl API (ADR 0006).
 */

import type { MarketSession, Quote } from "./api/overview";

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

// ---------------------------------------------------------------- market session (step 9d)

/**
 * During the regular session, prices whose newest trade (`as_of`) is more than this
 * old count as "Delayed" (design section 4). Exactly 60 s is not delayed.
 */
export const DELAYED_AFTER_MS = 60_000;

const nyHourMinute = new Intl.DateTimeFormat("en-GB", {
  timeZone: NY,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const nyWeekday = new Intl.DateTimeFormat("en-GB", {
  timeZone: NY,
  weekday: "short",
});

const DAY_MS = 86_400_000;

/** Whole New York calendar days from `now` to `target` (0 = same New York day). */
function nyDaysBetween(now: Date, target: Date): number {
  // The "YYYY-MM-DD" keys parse as UTC midnights: their difference is whole days,
  // with no daylight-saving hour in between to round away.
  const day = (time: Date) => Date.parse(nyDateKey(time));
  return Math.round((day(target) - day(now)) / DAY_MS);
}

/** How the day of the next open is written: "today", "tomorrow", "Mon", or "Thu 17 Dec". */
function openDayText(nextOpen: Date, now: Date): string {
  const days = nyDaysBetween(now, nextOpen);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 6) return nyWeekday.format(nextOpen);
  return `${nyWeekday.format(nextOpen)} ${nyDay.format(nextOpen)}`;
}

/**
 * Time left as one rounded-down figure, in formatAge's units: "under 1 min", "47 min",
 * "1 h", "2 h 13 min". Rounding down means it never promises more time than is left.
 */
export function countdownText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export type SessionState = "open" | "closed" | "unknown";

/**
 * The session as of the browser's `now`, from the API's last clock reading.
 * Once `next_close` has passed the market counts as closed, even before the next
 * poll brings a new reading (at most 15 s later).
 */
export function sessionState(
  session: MarketSession | null,
  now: Date,
): SessionState {
  if (session === null) return "unknown";
  if (session.is_open && now.getTime() < Date.parse(session.next_close)) {
    return "open";
  }
  return "closed";
}

/**
 * The top line's session text, or null when the session is unknown:
 * "Market open, closes in 2 h 13 min" · "Market closed, opens Mon 09:30 ET".
 * Every time comes from the clock reading: half days, holidays and late opens need
 * no hard-coded hours. A reading already past its transition says only "Market closed"
 * until the next poll replaces it.
 */
export function sessionText(
  session: MarketSession | null,
  now: Date,
): string | null {
  const state = sessionState(session, now);
  if (session === null || state === "unknown") return null;
  if (state === "open") {
    const left = Date.parse(session.next_close) - now.getTime();
    return `Market open, closes in ${countdownText(left)}`;
  }
  const nextOpen = new Date(session.next_open);
  if (session.is_open || nextOpen.getTime() <= now.getTime()) {
    return "Market closed";
  }
  return `Market closed, opens ${openDayText(nextOpen, now)} ${nyHourMinute.format(nextOpen)} ET`;
}

/**
 * "Delayed": only while the session is open, when the overall `as_of` is more than
 * DELAYED_AFTER_MS old. In the first minute after the open, the age counts from the
 * open (`opened_at`), because `as_of` is still the previous evening's trade.
 * Closed, unknown, or no live price at all (the data notes explain that): never.
 */
export function isDelayed(
  asOf: string | null,
  session: MarketSession | null,
  now: Date,
): boolean {
  if (asOf === null || session === null) return false;
  if (sessionState(session, now) !== "open") return false;
  const since = Math.max(
    Date.parse(asOf),
    session.opened_at === null ? -Infinity : Date.parse(session.opened_at),
  );
  return now.getTime() - since > DELAYED_AFTER_MS;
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
