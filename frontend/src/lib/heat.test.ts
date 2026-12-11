import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changeText } from "./display";
import {
  HEAT_BINS,
  HEAT_CLASS,
  heatBin,
  heatCell,
  heatChangeText,
} from "./heat";

// Heat-grid display rules: docs/design/dashboard-layout.md, sections 4 and 5.

describe("heatBin", () => {
  it("sorts values inside the bins into the 7 bins of the design", () => {
    expect(heatBin(-3.1)).toBe("down-3");
    expect(heatBin(-1.5)).toBe("down-2");
    expect(heatBin(-0.6)).toBe("down-1");
    expect(heatBin(0.1)).toBe("flat");
    expect(heatBin(0.6)).toBe("up-1");
    expect(heatBin(1.5)).toBe("up-2");
    expect(heatBin(3.1)).toBe("up-3");
  });

  it("puts a value exactly on a boundary in the stronger bin, mirrored for losses", () => {
    expect(heatBin(-2)).toBe("down-3");
    expect(heatBin(-1)).toBe("down-2");
    expect(heatBin(-0.25)).toBe("down-1");
    expect(heatBin(0.25)).toBe("up-1");
    expect(heatBin(1)).toBe("up-2");
    expect(heatBin(2)).toBe("up-3");
  });

  it("decides on the value rounded to 2 decimals, as the cell prints it", () => {
    expect(heatBin(0.249)).toBe("up-1"); // prints "+0.25 %"
    expect(heatBin(0.244)).toBe("flat"); // prints "+0.24 %"
    expect(heatBin(1.996)).toBe("up-3"); // prints "+2.00 %"
    expect(heatBin(-0.004)).toBe("flat"); // prints "±0.00 %": no red for a zero
  });

  it("gives a gain and the same-sized loss the same strength", () => {
    for (const x of [0.1, 0.25, 0.7, 1, 1.4, 2, 5]) {
      const up = heatBin(x);
      expect(heatBin(-x)).toBe(up.replace("up", "down"));
    }
  });

  it("is 'none' for a missing change", () => {
    expect(heatBin(null)).toBe("none");
  });

  // Values whose last digit sits right at a rounding edge. Whatever the rounding
  // does with them, the colour must match the printed number.
  const EDGES = [
    0.245, 0.255, 0.995, 1.005, 1.995, 2.005, -0.245, -0.995, -1.005, -1.995,
  ];

  it("always agrees with the number the cell prints", () => {
    for (const x of EDGES) {
      const printed = Number(heatChangeText(x).replace("−", "-").slice(0, -2));
      expect(heatBin(x), `${x} prints ${heatChangeText(x)}`).toBe(
        heatBin(printed),
      );
    }
  });

  it("agrees with changeText's direction: a gain is never in a loss bin", () => {
    for (const x of [...EDGES, 0, 0.004, -0.004, 0.005, -0.006, 0.2, -0.2]) {
      const bin = heatBin(x);
      const { tone } = changeText(x);
      if (tone === "flat") expect(bin, `${x}`).toBe("flat"); // "±0.00 %" is grey
      if (bin.startsWith("up")) expect(tone, `${x}`).toBe("up");
      if (bin.startsWith("down")) expect(tone, `${x}`).toBe("down");
    }
  });
});

describe("heatChangeText", () => {
  it("prints a signed change with the real minus sign and no arrow", () => {
    expect(heatChangeText(0.62)).toBe("+0.62 %");
    expect(heatChangeText(-0.37)).toBe("−0.37 %");
    expect(heatChangeText(-12.345)).toBe("−12.35 %");
  });

  it("prints ±0.00 % for a change that rounds to zero, from either side", () => {
    expect(heatChangeText(0)).toBe("±0.00 %");
    expect(heatChangeText(-0.004)).toBe("±0.00 %");
  });

  it("prints an em dash for a missing change", () => {
    expect(heatChangeText(null)).toBe("—");
  });
});

describe("HEAT_CLASS", () => {
  it("has whole fill and label class names for every bin", () => {
    expect(Object.keys(HEAT_CLASS).sort()).toEqual([...HEAT_BINS].sort());
  });

  it("uses the label colours of the design table", () => {
    expect(HEAT_CLASS["down-3"].label).toBe("text-heat-label-dark");
    expect(HEAT_CLASS["up-3"].label).toBe("text-heat-label-dark");
    for (const bin of ["down-2", "down-1", "flat", "up-1", "up-2"] as const) {
      expect(HEAT_CLASS[bin].label).toBe("text-white");
    }
    expect(HEAT_CLASS.none.label).toBe("text-ink-2");
  });

  it("draws 'no data' as a dashed outline without fill, unlike the solid flat cell", () => {
    expect(HEAT_CLASS.none.fill).toContain("border-dashed");
    expect(HEAT_CLASS.none.fill).not.toMatch(/\bbg-/);
    expect(HEAT_CLASS.flat.fill).toContain("bg-heat-flat");
    expect(HEAT_CLASS.flat.fill).not.toContain("border-dashed");
  });

  it("fills each change bin with its own heat token", () => {
    for (const bin of HEAT_BINS) {
      if (bin !== "none")
        expect(HEAT_CLASS[bin].fill).toContain(`bg-heat-${bin}`);
    }
  });

  it("only names colours defined as tokens in globals.css (a typo would build no CSS)", () => {
    const css = readFileSync(
      new URL("../app/globals.css", import.meta.url),
      "utf8",
    );
    const tokens = new Set(
      [...css.matchAll(/--color-([\w-]+):/g)].map((match) => match[1]),
    );
    tokens.add("transparent"); // a built-in Tailwind keyword, not a theme colour
    for (const { fill, label } of Object.values(HEAT_CLASS)) {
      for (const cls of `${fill} ${label}`.split(" ")) {
        const colour = cls.match(/^(?:bg|text|border)-(.+)$/)?.[1];
        if (colour === undefined || colour === "dashed") continue;
        expect(tokens, cls).toContain(colour);
      }
    }
  });
});

describe("heatCell", () => {
  const history = [
    { date: "2026-12-08", close: 100 },
    { date: "2026-12-09", close: 98 },
  ];

  it("shows a live quote with its bin and change, not marked stale", () => {
    expect(
      heatCell({
        symbol: "XLK",
        price_source: "live",
        change_pct: 0.62,
        history,
      }),
    ).toEqual({
      bin: "up-1",
      text: "+0.62 %",
      staleTag: null,
      label: "XLK +0.62 %",
    });
  });

  it("marks a last_close quote with the close's date, and keeps its bin", () => {
    expect(
      heatCell({
        symbol: "XOM",
        price_source: "last_close",
        change_pct: -2,
        history,
      }),
    ).toEqual({
      bin: "down-3",
      text: "−2.00 %",
      staleTag: "Close 9 Dec",
      label: "XOM −2.00 %, Close 9 Dec",
    });
  });

  it("shows no data when there is no price source, whatever change_pct says", () => {
    expect(
      heatCell({
        symbol: "XLRE",
        price_source: null,
        change_pct: 1.5,
        history: [],
      }),
    ).toEqual({
      bin: "none",
      text: "—",
      staleTag: null,
      label: "XLRE no data",
    });
  });

  it("is in bin 'none' but not stale-tagged for a live price without a change", () => {
    expect(
      heatCell({
        symbol: "APP",
        price_source: "live",
        change_pct: null,
        history,
      }),
    ).toEqual({
      bin: "none",
      text: "—",
      staleTag: null,
      label: "APP no change",
    });
  });
});
