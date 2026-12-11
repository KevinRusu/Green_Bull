import { describe, expect, it } from "vitest";
import { sparklineGeometry, sparklineValues } from "./sparkline";

// Sparkline: docs/design/dashboard-layout.md, section 4 ("30 stored closes as a
// quiet grey line + the live price as the last point").

describe("sparklineValues", () => {
  const history = [
    { date: "2026-12-08", close: 498 },
    { date: "2026-12-09", close: 500 },
  ];

  it("appends the live price when it is from a later New York day than the last close", () => {
    const quote = {
      price: 503,
      price_source: "live" as const,
      price_time: "2026-12-10T18:45:52Z", // 13:45 ET on 10 Dec
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 500, 503]);
  });

  it("replaces the last close when that day's bar is already stored (one point per day)", () => {
    const quote = {
      price: 501,
      price_source: "live" as const,
      price_time: "2026-12-09T22:30:00Z", // 17:30 ET on 9 Dec, after the close
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 501]);
  });

  it("compares New York days, not UTC days", () => {
    // 01:00 UTC on the 10th is still 20:00 on the 9th in New York.
    const quote = {
      price: 501,
      price_source: "live" as const,
      price_time: "2026-12-10T01:00:00Z",
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 501]);
  });

  it("last_close: the price already is the last close, so nothing is added", () => {
    const quote = {
      price: 500,
      price_source: "last_close" as const,
      price_time: null,
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 500]);
  });

  it("no price: only the stored closes", () => {
    const quote = {
      price: null,
      price_source: null,
      price_time: null,
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 500]);
  });

  it("live price without history: one point", () => {
    const quote = {
      price: 503,
      price_source: "live" as const,
      price_time: "2026-12-10T18:45:52Z",
      history: [],
    };
    expect(sparklineValues(quote)).toEqual([503]);
  });

  it("ignores a live price older than the last stored close", () => {
    const quote = {
      price: 497,
      price_source: "live" as const,
      price_time: "2026-12-08T18:00:00Z",
      history,
    };
    expect(sparklineValues(quote)).toEqual([498, 500]);
  });
});

describe("sparklineGeometry", () => {
  it("returns null for no values (nothing to draw)", () => {
    expect(sparklineGeometry([], 100, 20)).toBeNull();
  });

  it("one value: no line, the end dot at the right edge, vertically centred", () => {
    expect(sparklineGeometry([5], 100, 20)).toEqual({
      path: "",
      end: { x: 100, y: 10 },
    });
  });

  it("all-equal values: a flat line through the middle", () => {
    expect(sparklineGeometry([7, 7, 7], 100, 20)).toEqual({
      path: "M0,10 L50,10 L100,10",
      end: { x: 100, y: 10 },
    });
  });

  it("spreads points evenly; the highest value is at the top (SVG y grows downward)", () => {
    expect(sparklineGeometry([1, 3, 2], 100, 20)).toEqual({
      path: "M0,20 L50,0 L100,10",
      end: { x: 100, y: 10 },
    });
  });

  it("keeps a padding inside the box, so the line and dot are not clipped", () => {
    expect(sparklineGeometry([1, 3], 100, 20, 2)).toEqual({
      path: "M2,18 L98,2",
      end: { x: 98, y: 2 },
    });
  });

  it("rounds coordinates to 2 decimals (short paths, stable tests)", () => {
    const geometry = sparklineGeometry([0, 1, 2, 3], 10, 10);
    expect(geometry?.path).toBe("M0,10 L3.33,6.67 L6.67,3.33 L10,0");
  });

  it("rejects a box with no room left inside the padding", () => {
    expect(() => sparklineGeometry([1, 2], 4, 20, 2)).toThrow(RangeError);
  });
});
