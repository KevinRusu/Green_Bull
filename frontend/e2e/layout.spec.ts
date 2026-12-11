import { expect, test, type Page } from "@playwright/test";
import { DASHBOARD_LAYOUT, PANELS } from "../src/lib/dashboard";
import { GRID_COLUMNS } from "../src/lib/grid";
import { OVERVIEW } from "./fixtures/overview";
import { mockApi } from "./mockApi";

// Shell sizes from docs/design/dashboard-layout.md, section 2.
const ROW_HEIGHT = 40;
const GAP = 10;

// Invented data only: these tests never reach the real API (ARCHITECTURE.md §5).
test.beforeEach(async ({ page }) => {
  await mockApi(page, OVERVIEW);
});

/** The rendered box of every panel, in DASHBOARD_LAYOUT (reading) order. */
async function panelBoxes(page: Page) {
  return Promise.all(
    DASHBOARD_LAYOUT.map(async (item) => {
      const name = PANELS[item.i].title;
      const box = await page
        .getByRole("region", { name, exact: true })
        .boundingBox();
      if (!box) throw new Error(`Panel "${name}" is not rendered`);
      return { item, box };
    }),
  );
}

async function pageScrollSize(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));
}

test.describe("at 1440×790, the browser viewport of a 1440×900 laptop", () => {
  test.use({ viewport: { width: 1440, height: 790 } });

  test("the whole shell fits without page scroll", async ({
    page,
  }, testInfo) => {
    await page.goto("/");

    const size = await pageScrollSize(page);
    expect(size.scrollHeight, "page scrolls vertically").toBeLessThanOrEqual(
      size.innerHeight,
    );
    expect(size.scrollWidth, "page scrolls horizontally").toBeLessThanOrEqual(
      size.innerWidth,
    );

    await expect(page.getByRole("navigation", { name: "Main" })).toBeInViewport(
      { ratio: 1 },
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Dashboard" }),
    ).toBeInViewport({ ratio: 1 });
    for (const item of DASHBOARD_LAYOUT) {
      await expect(
        page.getByRole("region", { name: PANELS[item.i].title, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    }
    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeInViewport({ ratio: 1 });
    await expect(footer).toContainText("Paper trading. Not investment advice.");

    await page.screenshot({
      path: testInfo.outputPath("dashboard-1440x790.png"),
    });
  });
});

for (const width of [1440, 1200]) {
  test.describe(`at ${width} px wide (12-column grid)`, () => {
    test.use({ viewport: { width, height: 790 } });

    test("every panel sits where the layout array puts it", async ({
      page,
    }) => {
      await page.goto("/");
      const grid = await page
        .getByRole("main")
        .locator(":scope > div")
        .boundingBox();
      if (!grid) throw new Error("Dashboard grid is not rendered");
      const columnWidth =
        (grid.width - (GRID_COLUMNS - 1) * GAP) / GRID_COLUMNS;

      for (const { item, box } of await panelBoxes(page)) {
        const expected = {
          x: grid.x + item.x * (columnWidth + GAP),
          y: grid.y + item.y * (ROW_HEIGHT + GAP),
          width: item.w * columnWidth + (item.w - 1) * GAP,
          height: item.h * ROW_HEIGHT + (item.h - 1) * GAP,
        };
        for (const key of ["x", "y", "width", "height"] as const) {
          expect(box[key], `${item.i}: ${key}`).toBeCloseTo(expected[key], 0);
        }
      }
    });
  });
}

test.describe("at 1199 px wide, just below the breakpoint (one column)", () => {
  test.use({ viewport: { width: 1199, height: 790 } });

  test("stacks the panels full width in reading order", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    const boxes = (await panelBoxes(page)).map(({ box }) => box);

    for (const box of boxes) {
      expect(box.x).toBeCloseTo(boxes[0].x, 0);
      expect(box.width).toBeCloseTo(boxes[0].width, 0);
    }
    for (let k = 1; k < boxes.length; k++) {
      expect(boxes[k].y).toBeGreaterThanOrEqual(
        boxes[k - 1].y + boxes[k - 1].height,
      );
    }
    const size = await pageScrollSize(page);
    expect(size.scrollWidth, "page scrolls horizontally").toBeLessThanOrEqual(
      size.innerWidth,
    );

    await page.screenshot({
      path: testInfo.outputPath("dashboard-1199-one-column.png"),
      fullPage: true,
    });
  });
});
