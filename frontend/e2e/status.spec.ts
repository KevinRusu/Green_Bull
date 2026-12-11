import { expect, test, type Page } from "@playwright/test";
import {
  FIXTURE_NOW,
  OVERVIEW,
  OVERVIEW_WITHOUT_NOTES,
} from "./fixtures/overview";
import { mockApi } from "./mockApi";

// Top-line status and footer source (design sections 2 and 4), against invented data.

test.use({ viewport: { width: 1440, height: 790 } });

test.beforeEach(async ({ page }) => {
  // Freeze Date at 9 s after the fixture's as_of. Timers still run, so polling works.
  await page.clock.setFixedTime(FIXTURE_NOW);
});

const topLine = (page: Page) => page.getByRole("banner");

test("shows freshness from as_of and the API's data source", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  await expect(topLine(page)).toContainText(
    "Prices as of 13:45:52 ET (9 s ago)",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    OVERVIEW.data_source,
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Paper trading. Not investment advice.",
  );
});

test("the data-notes button opens the notes verbatim and Escape closes them", async ({
  page,
}, testInfo) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const button = page.getByRole("button", { name: "⚠ 2 data notes" });
  await expect(button).toBeVisible();
  const notes = page.locator("#data-notes");
  await expect(notes).toBeHidden();

  await button.click();
  await expect(notes).toBeVisible();
  await expect(notes.getByRole("listitem")).toHaveText(OVERVIEW.notes);
  await page.screenshot({
    path: testInfo.outputPath("data-notes-open.png"),
  });

  await page.keyboard.press("Escape");
  await expect(notes).toBeHidden();
});

test("shows no notes button when there are no notes", async ({ page }) => {
  await mockApi(page, OVERVIEW_WITHOUT_NOTES);
  await page.goto("/");

  await expect(topLine(page)).toContainText("Prices as of 13:45:52 ET");
  await expect(page.getByRole("button", { name: /data note/ })).toHaveCount(0);
});

test("backend down from the start: warns, and the footer names no source", async ({
  page,
}) => {
  await mockApi(page, "down");
  await page.goto("/");

  await expect(topLine(page)).toContainText("⚠ API unreachable. Retrying.");
  await expect(topLine(page)).not.toContainText("Prices as of");
  await expect(page.getByRole("contentinfo")).toContainText(
    "No data source connected.",
  );
});

test("backend goes down after data arrived: keeps the last data and warns", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");
  await expect(topLine(page)).toContainText("Prices as of 13:45:52 ET");

  await page.unrouteAll();
  await mockApi(page, "down");
  // Refetch now instead of waiting 15 s for the next poll: TanStack Query
  // refetches when the tab becomes visible again.
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );

  await expect(topLine(page)).toContainText(
    "⚠ API unreachable. Showing the last data; retrying.",
  );
  await expect(topLine(page)).toContainText("Prices as of 13:45:52 ET");
  await expect(page.getByRole("contentinfo")).toContainText(
    OVERVIEW.data_source,
  );
});
