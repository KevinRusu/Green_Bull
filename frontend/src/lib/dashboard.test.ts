import { describe, expect, it } from "vitest";
import { DASHBOARD_LAYOUT, DASHBOARD_ROWS } from "./dashboard";
import { GRID_COLUMNS } from "./grid";

describe("DASHBOARD_LAYOUT", () => {
  it("lists the panels in reading order (DOM, keyboard and single-column order)", () => {
    expect(DASHBOARD_LAYOUT.map((item) => item.i)).toEqual([
      "indices",
      "next",
      "today",
      "sectors",
      "news",
      "global",
    ]);
  });

  it("tiles the 12 × 14 grid exactly: no overlaps, no gaps, nothing outside", () => {
    const owner = new Map<string, string>();
    for (const item of DASHBOARD_LAYOUT) {
      for (let row = item.y; row < item.y + item.h; row++) {
        for (let col = item.x; col < item.x + item.w; col++) {
          const cell = `row ${row}, column ${col}`;
          expect(col, `${item.i} spills past the last column`).toBeLessThan(
            GRID_COLUMNS,
          );
          expect(row, `${item.i} spills past the last row`).toBeLessThan(
            DASHBOARD_ROWS,
          );
          expect(
            owner.get(cell),
            `${cell} is covered by both ${owner.get(cell)} and ${item.i}`,
          ).toBeUndefined();
          owner.set(cell, item.i);
        }
      }
    }
    expect(owner.size).toBe(GRID_COLUMNS * DASHBOARD_ROWS);
  });
});
