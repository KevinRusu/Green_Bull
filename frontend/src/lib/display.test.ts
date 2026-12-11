import { describe, expect, it } from "vitest";
import type { MarketSession } from "./api/overview";
import {
  DELAYED_AFTER_MS,
  changeText,
  closeTag,
  countdownText,
  formatAge,
  formatNumber,
  freshnessText,
  isDelayed,
  notesLabel,
  priceDisplay,
  sessionState,
  sessionText,
} from "./display";

// Display rules: docs/design/dashboard-layout.md, section 4.

describe("formatNumber", () => {
  it("shows null as an em dash, never 0.00", () => {
    expect(formatNumber(null)).toBe("—");
  });

  it("formats with a fixed number of decimals and thousands separators", () => {
    expect(formatNumber(5123.4)).toBe("5,123.40");
    expect(formatNumber(0.6612, 1)).toBe("0.7");
  });

  it("writes negatives with the real minus sign U+2212", () => {
    expect(formatNumber(-0.37)).toBe("−0.37");
  });

  it("shows 0 as 0.00 (zero is a value, not missing data)", () => {
    expect(formatNumber(0)).toBe("0.00");
  });
});

describe("formatAge", () => {
  it.each([
    [0, "0 s"],
    [9, "9 s"],
    [59, "59 s"],
    [60, "1 min"],
    [3599, "59 min"],
    [3600, "1 h"],
    [17 * 3600 + 1800, "17 h"],
    [47 * 3600, "47 h"],
    [48 * 3600, "2 d"],
  ])("%i seconds → %s", (seconds, text) => {
    expect(formatAge(seconds * 1000)).toBe(text);
  });

  it("treats a clock slightly behind the server as 0 s, not negative", () => {
    expect(formatAge(-1500)).toBe("0 s");
  });
});

describe("freshnessText", () => {
  // 2026-12-10 is a Thursday; New York is on EST (UTC−5) in December.
  const now = new Date("2026-12-10T18:46:01Z"); // 13:46:01 ET

  it("shows as_of in New York time with the age (the design's example)", () => {
    expect(freshnessText("2026-12-10T18:45:52Z", now)).toBe(
      "Prices as of 13:45:52 ET (9 s ago)",
    );
  });

  it("adds the New York date when as_of is not today in New York", () => {
    // 21 h 46 min earlier: ages round down to whole units.
    expect(freshnessText("2026-12-09T20:59:59Z", now)).toBe(
      "Prices as of 9 Dec 15:59:59 ET (21 h ago)",
    );
  });

  it("uses the New York date, not the UTC date, to decide 'today'", () => {
    // 01:30 UTC on the 11th is still 20:30 on the 10th in New York.
    const evening = new Date("2026-12-11T01:31:00Z");
    expect(freshnessText("2026-12-11T01:30:00Z", evening)).toBe(
      "Prices as of 20:30:00 ET (1 min ago)",
    );
  });

  it("follows daylight saving time (EDT, UTC−4, in July)", () => {
    const july = new Date("2026-07-15T17:45:57Z");
    expect(freshnessText("2026-07-15T17:45:52Z", july)).toBe(
      "Prices as of 13:45:52 ET (5 s ago)",
    );
  });

  it("uses a 24-hour clock, so midnight is 00, not 24", () => {
    const night = new Date("2026-12-10T05:00:10Z");
    expect(freshnessText("2026-12-10T05:00:00Z", night)).toBe(
      "Prices as of 00:00:00 ET (10 s ago)",
    );
  });

  it("shows a dash when there is no live data (as_of is null)", () => {
    expect(freshnessText(null, now)).toBe("Prices as of —");
  });
});

describe("notesLabel", () => {
  it("returns null when there are no notes, so no button is shown", () => {
    expect(notesLabel(0)).toBeNull();
  });

  it("uses the singular for one note", () => {
    expect(notesLabel(1)).toBe("1 data note");
  });

  it("uses the plural for several notes", () => {
    expect(notesLabel(2)).toBe("2 data notes");
  });
});

describe("changeText", () => {
  it("shows a gain with arrow, plus sign and the up tone", () => {
    expect(changeText(0.62)).toEqual({ text: "▲ +0.62 %", tone: "up" });
  });

  it("shows a loss with arrow, the real minus sign U+2212 and the down tone", () => {
    expect(changeText(-0.37)).toEqual({ text: "▼ −0.37 %", tone: "down" });
  });

  it("shows exactly zero as flat", () => {
    expect(changeText(0)).toEqual({ text: "◆ ±0.00 %", tone: "flat" });
  });

  it.each([0.004, -0.004])(
    "decides flat on the rounded value: %f prints 0.00, so it is flat",
    (pct) => {
      expect(changeText(pct)).toEqual({ text: "◆ ±0.00 %", tone: "flat" });
    },
  );

  it("is not flat once the change rounds to 0.01", () => {
    expect(changeText(0.005)).toEqual({ text: "▲ +0.01 %", tone: "up" });
    expect(changeText(-0.006)).toEqual({ text: "▼ −0.01 %", tone: "down" });
  });

  it("uses thousands separators for big moves", () => {
    expect(changeText(1234.5).text).toBe("▲ +1,234.50 %");
  });

  it("shows null as a dash with no direction", () => {
    expect(changeText(null)).toEqual({ text: "—", tone: "none" });
  });
});

describe("closeTag", () => {
  it("names the date of the last history point (the design's example)", () => {
    const history = [
      { date: "2026-12-08", close: 1 },
      { date: "2026-12-09", close: 2 },
    ];
    expect(closeTag(history)).toBe("Close 9 Dec");
  });

  it("reads the date as a calendar day, not as UTC midnight (the day before in New York)", () => {
    // new Date("2026-12-01") is UTC midnight, which is 30 Nov in New York.
    expect(closeTag([{ date: "2026-12-01", close: 1 }])).toBe("Close 1 Dec");
  });

  it("returns null without history", () => {
    expect(closeTag([])).toBeNull();
  });
});

describe("priceDisplay", () => {
  const history = [
    { date: "2026-12-08", close: 498 },
    { date: "2026-12-09", close: 500 },
  ];

  it("live: the price in normal ink, no tag", () => {
    expect(
      priceDisplay({ price: 5123.4, price_source: "live", history }),
    ).toEqual({ text: "5,123.40", dimmed: false, tag: null });
  });

  it("last_close: the price in secondary ink with a 'Close <date>' tag", () => {
    expect(
      priceDisplay({ price: 500, price_source: "last_close", history }),
    ).toEqual({ text: "500.00", dimmed: true, tag: "Close 9 Dec" });
  });

  it("no price: a dash, no tag", () => {
    expect(
      priceDisplay({ price: null, price_source: null, history: [] }),
    ).toEqual({ text: "—", dimmed: false, tag: null });
  });

  it("no price source but a stray number: still a dash (source decides)", () => {
    expect(priceDisplay({ price: 500, price_source: null, history })).toEqual({
      text: "—",
      dimmed: false,
      tag: null,
    });
  });
});

// ---------------------------------------------------------------- market session (step 9d)
// All sessions are invented. December: New York is on EST (UTC−5), so 09:30 ET = 14:30Z.

/** Thursday 10 Dec 2026: opened 09:30 ET, closes 16:00 ET, next open Friday. */
const OPEN: MarketSession = {
  is_open: true,
  next_open: "2026-12-11T14:30:00Z",
  next_close: "2026-12-10T21:00:00Z",
  opened_at: "2026-12-10T14:30:00Z",
  as_of: "2026-12-10T18:45:00Z",
};

/** Closed, opening at `nextOpen` (09:30 ET on that day). */
function closed(nextOpen: string): MarketSession {
  return {
    is_open: false,
    next_open: nextOpen,
    next_close: "2026-12-31T21:00:00Z",
    opened_at: null,
    as_of: "2026-12-10T23:00:00Z",
  };
}

describe("countdownText", () => {
  it.each([
    [0, "under 1 min"],
    [59_999, "under 1 min"],
    [60_000, "1 min"],
    [47 * 60_000 + 59_000, "47 min"], // rounded down, as formatAge
    [59 * 60_000, "59 min"],
    [60 * 60_000, "1 h"],
    [2 * 3600_000 + 13 * 60_000 + 59_000, "2 h 13 min"],
    [6 * 3600_000 + 30 * 60_000, "6 h 30 min"],
  ])("%i ms → %s", (ms, text) => {
    expect(countdownText(ms)).toBe(text);
  });

  it("treats a time already past as under 1 min, never negative", () => {
    expect(countdownText(-5_000)).toBe("under 1 min");
  });
});

describe("sessionState", () => {
  it("is unknown without a session", () => {
    expect(sessionState(null, new Date("2026-12-10T18:46:00Z"))).toBe(
      "unknown",
    );
  });

  it("is open while is_open and before next_close", () => {
    expect(sessionState(OPEN, new Date("2026-12-10T20:59:59Z"))).toBe("open");
  });

  it("is closed from next_close on, even before the next poll says so", () => {
    expect(sessionState(OPEN, new Date("2026-12-10T21:00:00Z"))).toBe("closed");
  });

  it("is closed when the clock says closed", () => {
    const night = new Date("2026-12-11T02:00:00Z");
    expect(sessionState(closed("2026-12-11T14:30:00Z"), night)).toBe("closed");
  });
});

describe("sessionText", () => {
  it("open: says when it closes, with a countdown", () => {
    expect(sessionText(OPEN, new Date("2026-12-10T18:46:01Z"))).toBe(
      "Market open, closes in 2 h 13 min",
    );
  });

  it("open, last seconds: under 1 min", () => {
    expect(sessionText(OPEN, new Date("2026-12-10T20:59:30Z"))).toBe(
      "Market open, closes in under 1 min",
    );
  });

  it("a half day counts down to the clock's early close, nothing hard-coded", () => {
    const halfDay = { ...OPEN, next_close: "2026-11-27T18:00:00Z" }; // 13:00 ET
    expect(sessionText(halfDay, new Date("2026-11-27T17:30:00Z"))).toBe(
      "Market open, closes in 30 min",
    );
  });

  it("just closed, before the next poll: plain 'Market closed'", () => {
    expect(sessionText(OPEN, new Date("2026-12-10T21:00:05Z"))).toBe(
      "Market closed",
    );
  });

  it("before the open on a trading day: opens today", () => {
    const morning = new Date("2026-12-10T12:00:00Z"); // 07:00 ET
    expect(sessionText(closed("2026-12-10T14:30:00Z"), morning)).toBe(
      "Market closed, opens today 09:30 ET",
    );
  });

  it("in the evening: opens tomorrow", () => {
    const evening = new Date("2026-12-10T23:00:00Z"); // 18:00 ET Thursday
    expect(sessionText(closed("2026-12-11T14:30:00Z"), evening)).toBe(
      "Market closed, opens tomorrow 09:30 ET",
    );
  });

  it("decides 'tomorrow' by the New York day, not UTC's", () => {
    // 20:30 ET Thursday is already Friday 01:30 in UTC.
    const lateEvening = new Date("2026-12-11T01:30:00Z");
    expect(sessionText(closed("2026-12-11T14:30:00Z"), lateEvening)).toBe(
      "Market closed, opens tomorrow 09:30 ET",
    );
  });

  it("over the weekend: the weekday", () => {
    const friday = new Date("2026-12-11T22:00:00Z"); // 17:00 ET Friday
    expect(sessionText(closed("2026-12-14T14:30:00Z"), friday)).toBe(
      "Market closed, opens Mon 09:30 ET",
    );
  });

  it("over a holiday weekend: still the weekday, up to 6 days ahead", () => {
    const christmasEve = new Date("2026-12-24T19:00:00Z"); // Thu 14:00 ET
    expect(sessionText(closed("2026-12-28T14:30:00Z"), christmasEve)).toBe(
      "Market closed, opens Mon 09:30 ET",
    );
  });

  it("a week or more ahead: weekday and date", () => {
    const now = new Date("2026-12-10T23:00:00Z");
    expect(sessionText(closed("2026-12-17T14:30:00Z"), now)).toBe(
      "Market closed, opens Thu 17 Dec 09:30 ET",
    );
  });

  it("takes the open time from next_open (a late open shows as such)", () => {
    const evening = new Date("2026-12-10T23:00:00Z");
    expect(sessionText(closed("2026-12-11T15:30:00Z"), evening)).toBe(
      "Market closed, opens tomorrow 10:30 ET",
    );
  });

  it("uses New York summer time in July (EDT, UTC−4)", () => {
    const evening = new Date("2026-07-15T23:00:00Z");
    expect(sessionText(closed("2026-07-16T13:30:00Z"), evening)).toBe(
      "Market closed, opens tomorrow 09:30 ET",
    );
  });

  it("a closed reading whose next_open has passed: plain 'Market closed'", () => {
    expect(
      sessionText(
        closed("2026-12-11T14:30:00Z"),
        new Date("2026-12-11T14:30:05Z"),
      ),
    ).toBe("Market closed");
  });

  it("unknown: no session text at all", () => {
    expect(sessionText(null, new Date("2026-12-10T18:46:00Z"))).toBeNull();
  });
});

describe("isDelayed", () => {
  const at = (iso: string) => new Date(iso);
  const asOf = "2026-12-10T18:45:00Z";

  it("is 60 s, as a named constant", () => {
    expect(DELAYED_AFTER_MS).toBe(60_000);
  });

  it("is not delayed at exactly 60 s, and is 1 ms later", () => {
    expect(isDelayed(asOf, OPEN, at("2026-12-10T18:46:00.000Z"))).toBe(false);
    expect(isDelayed(asOf, OPEN, at("2026-12-10T18:46:00.001Z"))).toBe(true);
  });

  it("never while closed: closed is normal", () => {
    const evening = at("2026-12-10T23:00:00Z");
    expect(isDelayed(asOf, closed("2026-12-11T14:30:00Z"), evening)).toBe(
      false,
    );
  });

  it("never after next_close, before the next poll says closed", () => {
    expect(isDelayed(asOf, OPEN, at("2026-12-10T21:00:00Z"))).toBe(false);
  });

  it("never when the session is unknown", () => {
    expect(isDelayed(asOf, null, at("2026-12-10T19:00:00Z"))).toBe(false);
  });

  it("not without any live price (the data notes say why instead)", () => {
    expect(isDelayed(null, OPEN, at("2026-12-10T19:00:00Z"))).toBe(false);
  });

  it("counts from the open, not from last night's trade, in the first minute", () => {
    const lastNight = "2026-12-10T00:59:00Z"; // 19:59 ET the evening before
    expect(isDelayed(lastNight, OPEN, at("2026-12-10T14:30:25Z"))).toBe(false);
    expect(isDelayed(lastNight, OPEN, at("2026-12-10T14:31:00.001Z"))).toBe(
      true,
    );
  });

  it("without opened_at, counts from as_of", () => {
    const noOpen = { ...OPEN, opened_at: null };
    expect(isDelayed(asOf, noOpen, at("2026-12-10T18:47:00Z"))).toBe(true);
  });
});
