import { describe, expect, it } from "vitest";
import { formatAge, formatNumber, freshnessText, notesLabel } from "./display";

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
