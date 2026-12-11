import { describe, expect, it } from "vitest";
import { GRID_COLUMNS, placePanel, type LayoutItem } from "./grid";

const item = (overrides: Partial<LayoutItem>): LayoutItem => ({
  i: "test",
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  ...overrides,
});

describe("placePanel", () => {
  it("turns 0-based x/y into 1-based CSS grid lines and w/h into spans", () => {
    expect(placePanel(item({ x: 0, y: 0, w: 12, h: 2 }))).toEqual({
      gridColumn: "1 / span 12",
      gridRow: "1 / span 2",
    });
  });

  it("places an item away from the top-left corner", () => {
    expect(placePanel(item({ x: 8, y: 2, w: 4, h: 2 }))).toEqual({
      gridColumn: "9 / span 4",
      gridRow: "3 / span 2",
    });
  });

  it("accepts an item that ends exactly at the last column", () => {
    expect(placePanel(item({ x: GRID_COLUMNS - 1, w: 1 })).gridColumn).toBe(
      "12 / span 1",
    );
  });

  it.each<[string, Partial<LayoutItem>]>([
    ["a negative x", { x: -1 }],
    ["a negative y", { y: -1 }],
    ["zero width", { w: 0 }],
    ["zero height", { h: 0 }],
    ["a fractional position", { x: 1.5 }],
    ["a fractional size", { h: 2.5 }],
    ["an item wider than the grid", { x: 8, w: 5 }],
  ])("rejects %s", (_label, overrides) => {
    expect(() => placePanel(item(overrides))).toThrow(RangeError);
  });

  it("names the offending item in the error", () => {
    expect(() => placePanel(item({ i: "news", w: 0 }))).toThrow(/"news"/);
  });
});
