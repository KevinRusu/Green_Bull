/**
 * Display rules: API values → the text on screen (docs/design/dashboard-layout.md,
 * section 4). Pure functions, so they are tested without a browser.
 *
 * Times arrive from the API as UTC ISO strings and are converted to New York
 * time only here, at the last moment, with the built-in Intl API (ADR 0006).
 */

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
