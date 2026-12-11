import { expect, test, type Page } from "@playwright/test";
import { OVERVIEW, OVERVIEW_NO_PRICE } from "./fixtures/overview";
import { mockApi } from "./mockApi";

// The "Major indices" panel (design sections 3–5), against INVENTED data only:
// these tests never reach the real API (ARCHITECTURE.md §5).

// Design tokens (design section 5) as the browser reports them.
const INK = "rgb(233, 236, 241)"; // --ink #e9ecf1
const INK_2 = "rgb(167, 175, 186)"; // --ink-2 #a7afba
const INK_3 = "rgb(138, 147, 160)"; // --ink-3 #8a93a0
const UP = "rgb(60, 192, 176)"; // --up #3cc0b0
const DOWN = "rgb(244, 112, 100)"; // --down #f47064
const UP_MARK = "rgb(38, 166, 154)"; // --up-mark #26a69a
const DOWN_MARK = "rgb(239, 83, 80)"; // --down-mark #ef5350

const tile = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Major indices" })
    .getByRole("listitem", { name, exact: true });

/** Number of points in a tile's sparkline line (one "M", then one "L" each). */
async function sparklinePoints(page: Page, name: string) {
  const d = await tile(page, name)
    .getByTestId("sparkline")
    .locator("path")
    .getAttribute("d");
  return (d ?? "").split(" ").length;
}

test.use({ viewport: { width: 1440, height: 790 } });

test("shows the four index ETFs, then VIX, in API order", async ({ page }) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const tiles = page
    .getByRole("region", { name: "Major indices" })
    .getByRole("listitem");
  await expect(tiles).toHaveCount(5);
  // A list item's accessible name comes from aria-label.
  for (const [k, name] of [
    "S&P 500",
    "Dow Jones Industrial Average",
    "Nasdaq-100",
    "Russell 2000",
    "VIX (volatility)",
  ].entries()) {
    await expect(tiles.nth(k)).toHaveAccessibleName(name);
  }
});

test("a gain: price in main ink, ▲ + change in the up colour, up-coloured end dot", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const spy = tile(page, "S&P 500");
  await expect(spy.getByText("500.00")).toHaveCSS("color", INK);
  await expect(spy.getByText("▲ +0.40 %")).toHaveCSS("color", UP);
  await expect(spy.locator("circle")).toHaveCSS("fill", UP_MARK);
  // 30 stored closes + the live price as the newest point.
  expect(await sparklinePoints(page, "S&P 500")).toBe(31);
});

test("a loss: ▼ with the real minus sign, down colour, down-coloured end dot", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const dia = tile(page, "Dow Jones Industrial Average");
  await expect(dia.getByText("▼ −0.25 %")).toHaveCSS("color", DOWN);
  await expect(dia.locator("circle")).toHaveCSS("fill", DOWN_MARK);
});

test("flat: ◆ ±0.00 % in grey, grey end dot", async ({ page }) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const qqq = tile(page, "Nasdaq-100");
  await expect(qqq.getByText("◆ ±0.00 %")).toHaveCSS("color", INK_2);
  await expect(qqq.locator("circle")).toHaveCSS("fill", INK_3);
});

test("last_close: price in secondary ink with a 'Close 9 Dec' tag; no live point", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const iwm = tile(page, "Russell 2000");
  await expect(iwm.getByText("199.00")).toHaveCSS("color", INK_2);
  await expect(iwm.getByText("Close 9 Dec")).toBeVisible();
  await expect(iwm.getByText("▼ −0.50 %")).toHaveCSS("color", DOWN);
  // The price IS the last close: the line has the 30 closes only.
  expect(await sparklinePoints(page, "Russell 2000")).toBe(30);
});

test("no price: dashes for price and change, and no sparkline", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW_NO_PRICE);
  await page.goto("/");

  const spy = tile(page, "S&P 500");
  await expect(spy.getByText("—", { exact: true })).toHaveCount(2);
  await expect(spy.getByTestId("sparkline")).toHaveCount(0);
  // The other tiles are unaffected.
  await expect(tile(page, "Nasdaq-100").getByText("450.00")).toBeVisible();
});

test("VIX: a 'not connected yet' tile, no price and no sparkline", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const vix = tile(page, "VIX (volatility)");
  await expect(vix.getByText("—", { exact: true })).toBeVisible();
  await expect(
    vix.getByText("End of day; source not connected yet"),
  ).toBeVisible();
  await expect(vix.getByTestId("sparkline")).toHaveCount(0);
});

test("backend down from the start: the panel says so instead of showing tiles", async ({
  page,
}) => {
  await mockApi(page, "down");
  await page.goto("/");

  const panel = page.getByRole("region", { name: "Major indices" });
  await expect(panel).toContainText("No prices: the API is unreachable.");
  await expect(panel.getByRole("listitem")).toHaveCount(0);
});

test.describe("at 1200 px, the narrowest 5-tile strip", () => {
  test.use({ viewport: { width: 1200, height: 790 } });

  test("every tile fits: no text leaves the tile, wraps or runs into the sparkline", async ({
    page,
  }, testInfo) => {
    await mockApi(page, OVERVIEW);
    await page.goto("/");
    const tiles = page
      .getByRole("region", { name: "Major indices" })
      .getByRole("listitem");
    await expect(tiles).toHaveCount(5);

    for (const item of await tiles.all()) {
      const name = await item.getAttribute("aria-label");
      const problems = await item.evaluate((li) => {
        const box = li.getBoundingClientRect();
        const spark = li.querySelector("svg")?.getBoundingClientRect();
        const found: string[] = [];
        for (const el of li.querySelectorAll("p, span")) {
          const rect = el.getBoundingClientRect();
          const text = el.textContent;
          if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5) {
            found.push(`"${text}" leaves the tile`);
          }
          if (spark && rect.right > spark.left + 0.5) {
            found.push(`"${text}" runs into the sparkline`);
          }
          // One line of the largest text (20 px) is about 26 px; two lines are more.
          if (rect.height > 30) found.push(`"${text}" wraps`);
        }
        return found;
      });
      expect(problems, `${name}`).toEqual([]);
    }

    await page.screenshot({
      path: testInfo.outputPath("indices-1200.png"),
      clip: { x: 0, y: 0, width: 1200, height: 150 },
    });
  });
});
