import { expect, test, type Page } from "@playwright/test";
import type { MarketOverview } from "../src/lib/api/overview";
import { OVERVIEW } from "./fixtures/overview";
import { mockApi } from "./mockApi";

// The sector heat grid (design sections 3–5), against INVENTED data only:
// these tests never reach the real API (ARCHITECTURE.md §5).

// Heat tokens (design section 5) as the browser reports them.
const FILL = {
  "down-3": "rgb(244, 112, 100)", // #f47064
  "down-2": "rgb(189, 58, 53)", // #bd3a35
  "down-1": "rgb(90, 43, 44)", // #5a2b2c
  flat: "rgb(58, 64, 74)", // #3a404a
  "up-1": "rgb(36, 93, 96)", // #245d60
  "up-2": "rgb(21, 128, 124)", // #15807c
  "up-3": "rgb(60, 192, 176)", // #3cc0b0
} as const;
const NO_FILL = "rgba(0, 0, 0, 0)";
const LABEL_DARK = "rgb(20, 23, 28)"; // #14171c
const WHITE = "rgb(255, 255, 255)";
const INK_2 = "rgb(167, 175, 186)"; // #a7afba
const INK_3 = "rgb(138, 147, 160)"; // #8a93a0

const PANEL = "Sectors and their largest stocks";
const panel = (page: Page) => page.getByRole("region", { name: PANEL });
/** A cell by ticker: its tooltip (title) starts with the ticker and a space. */
const cell = (page: Page, symbol: string) =>
  panel(page).locator(`td[title^="${symbol} "]`);

async function open(page: Page, overview: MarketOverview = OVERVIEW) {
  await mockApi(page, overview);
  await page.goto("/");
  await expect(panel(page).getByRole("table")).toBeVisible();
}

test.use({ viewport: { width: 1440, height: 790 } });

test("11 sectors in API (GICS) order, each the ETF then its 5 stocks", async ({
  page,
}) => {
  await open(page);

  const sectorNames = OVERVIEW.sectors.map((s) => s.name);
  await expect(panel(page).getByRole("rowheader")).toHaveText(sectorNames);

  const rows = panel(page).locator("tbody tr");
  await expect(rows).toHaveCount(11);
  for (const [k, sector] of OVERVIEW.sectors.entries()) {
    const titles = await rows
      .nth(k)
      .locator("td")
      .evaluateAll((tds) => tds.map((td) => td.getAttribute("title")));
    const symbols = titles.map((title) => title?.split(" ")[0]);
    expect(symbols, sector.name).toEqual([
      sector.symbol,
      ...sector.stocks.map((s) => s.symbol),
    ]);
  }
});

test("fills every bin, with boundaries in the stronger bin and rounding as printed", async ({
  page,
}) => {
  await open(page);

  const expected: [string, string, keyof typeof FILL][] = [
    ["UNH", "−3.20 %", "down-3"],
    ["GOOGL", "−2.00 %", "down-3"], // exactly −2
    ["CVX", "−1.90 %", "down-2"],
    ["META", "−1.00 %", "down-2"], // exactly −1
    ["MRK", "−0.90 %", "down-1"],
    ["XLC", "−0.25 %", "down-1"], // exactly −¼
    ["JNJ", "−0.20 %", "flat"],
    ["APP", "±0.00 %", "flat"],
    ["TTWO", "±0.00 %", "flat"], // −0.004: no red for a printed zero
    ["HD", "+0.24 %", "flat"], // 0.244
    ["NVDA", "+0.25 %", "up-1"], // exactly ¼
    ["XLY", "+0.25 %", "up-1"], // 0.249 prints +0.25, so it is coloured as +0.25
    ["ABBV", "+0.90 %", "up-1"],
    ["MSFT", "+1.00 %", "up-2"], // exactly 1
    ["GE", "+1.80 %", "up-2"],
    ["AAPL", "+2.00 %", "up-3"], // exactly 2
    ["AMZN", "+2.00 %", "up-3"], // 1.996
    ["GEV", "+4.20 %", "up-3"],
  ];
  for (const [symbol, text, bin] of expected) {
    const td = cell(page, symbol);
    await expect(td, symbol).toHaveCSS("background-color", FILL[bin]);
    await expect(td, symbol).toContainText(text);
  }
});

test("labels: dark ink on the two brightest bins, white on the others", async ({
  page,
}) => {
  await open(page);

  await expect(cell(page, "UNH")).toHaveCSS("color", LABEL_DARK); // down-3
  await expect(cell(page, "GEV")).toHaveCSS("color", LABEL_DARK); // up-3
  for (const symbol of ["CVX", "MRK", "JNJ", "ABBV", "GE"]) {
    await expect(cell(page, symbol), symbol).toHaveCSS("color", WHITE);
  }
});

test("no data is a dashed outline without fill, unlike the solid grey flat cell", async ({
  page,
}) => {
  await open(page);

  for (const symbol of ["PM", "XLRE"]) {
    const td = cell(page, symbol);
    await expect(td, symbol).toHaveCSS("background-color", NO_FILL);
    await expect(td, symbol).toHaveCSS("border-top-style", "dashed");
    await expect(td, symbol).toHaveCSS("border-top-color", INK_3);
    await expect(td, symbol).toHaveCSS("color", INK_2);
    await expect(td, symbol).toContainText("—");
    await expect(td, symbol).toHaveAccessibleName(`${symbol} no data`);
  }
  // A live price without a change (no previous close) is drawn the same way.
  await expect(cell(page, "XLF")).toHaveCSS("border-top-style", "dashed");
  await expect(cell(page, "XLF")).toHaveAccessibleName("XLF no change");

  const flat = cell(page, "APP");
  await expect(flat).toHaveCSS("background-color", FILL.flat);
  await expect(flat).toHaveCSS("border-top-color", NO_FILL); // transparent
});

test("last_close: keeps its bin, gets a corner mark, and the date in tooltip and name", async ({
  page,
}) => {
  await open(page);

  const wmt = cell(page, "WMT");
  await expect(wmt).toHaveCSS("background-color", FILL["up-2"]);
  await expect(wmt.locator("svg")).toHaveCount(1);
  await expect(wmt).toHaveAttribute("title", "WMT +1.20 %, Close 9 Dec");
  await expect(wmt).toHaveAccessibleName("WMT +1.20 %, Close 9 Dec");
  await expect(cell(page, "XLP").locator("svg")).toHaveCount(1);

  // Live cells have no mark; the legend explains it.
  await expect(cell(page, "COST").locator("svg")).toHaveCount(0);
  await expect(panel(page).getByText("last close, not live")).toBeVisible();
});

test("the legend: 8 keys in bin order; no stale key when every value is live", async ({
  page,
}) => {
  const allLive: MarketOverview = {
    ...OVERVIEW,
    sectors: OVERVIEW.sectors.map((s) => ({
      ...s,
      price_source: s.price_source && "live",
      stocks: s.stocks.map((q) => ({
        ...q,
        price_source: q.price_source && "live",
      })),
    })),
  };
  await open(page, allLive);

  const keys = panel(page)
    .getByRole("list", { name: "Heat colour key" })
    .getByRole("listitem");
  await expect(keys).toHaveText([
    "≤ −2",
    "−2 to −1",
    "−1 to −¼",
    "±¼",
    "¼ to 1",
    "1 to 2",
    "≥ 2",
    "no data",
  ]);
  await expect(keys.first()).toHaveCSS("background-color", FILL["down-3"]);
  await expect(keys.last()).toHaveCSS("border-top-style", "dashed");
  await expect(panel(page).getByText("last close, not live")).toHaveCount(0);
});

test("screen readers: column heads, row heads and one phrase per cell", async ({
  page,
}) => {
  await open(page);

  await expect(panel(page).getByRole("columnheader")).toHaveText([
    "Sector",
    "Sector ETF",
    "Largest stock",
    "2nd largest",
    "3rd largest",
    "4th largest",
    "5th largest",
  ]);
  // The visible ticker and number are aria-hidden; the name is the phrase.
  await expect(cell(page, "BRK.B")).toHaveAccessibleName("BRK.B −12.34 %");
  await expect(
    panel(page).getByRole("cell", { name: "XLK +0.81 %", exact: true }),
  ).toBeVisible();
});

test("backend down from the start: the panel says so instead of a grid", async ({
  page,
}) => {
  await mockApi(page, "down");
  await page.goto("/");

  await expect(panel(page)).toContainText("No prices: the API is unreachable.");
  await expect(panel(page).getByRole("table")).toHaveCount(0);
});

for (const width of [1440, 1200]) {
  test.describe(`at ${width}×790`, () => {
    test.use({ viewport: { width, height: 790 } });

    test("fits its box: equal rows, no scroll, no clipped text or names", async ({
      page,
    }, testInfo) => {
      await open(page);

      const report = await panel(page).evaluate((section) => {
        const body = section.querySelector("h2 + div") as HTMLElement;
        const rows = [...section.querySelectorAll("tbody tr")].map(
          (row) => row.getBoundingClientRect().height,
        );
        const overflows = (el: Element) =>
          el.scrollWidth > el.clientWidth ||
          el.scrollHeight > el.clientHeight + 1;
        const clipped = [...section.querySelectorAll("td [aria-hidden] span")]
          .filter(overflows)
          .map((el) => el.closest("td")?.title);
        const cutNames = [...section.querySelectorAll("tbody th span span")]
          .filter(overflows)
          .map((el) => el.textContent);
        return {
          bodyOverflow: body.scrollHeight - body.clientHeight,
          rowSpread: Math.max(...rows) - Math.min(...rows),
          minRow: Math.min(...rows),
          clipped,
          cutNames,
        };
      });

      expect(report.bodyOverflow, "the panel scrolls").toBe(0);
      expect(report.rowSpread, "rows differ in height").toBeLessThanOrEqual(1);
      expect(report.minRow, "rows too short for a cell").toBeGreaterThanOrEqual(
        24,
      );
      expect(report.clipped, "cells with clipped text").toEqual([]);
      expect(report.cutNames, "sector names cut off").toEqual([]);

      await panel(page).screenshot({
        path: testInfo.outputPath(`sectors-${width}.png`),
      });
    });
  });
}
