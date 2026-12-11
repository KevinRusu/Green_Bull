import { expect, test, type Page } from "@playwright/test";
import {
  FIXTURE_AS_OF,
  FIXTURE_NOW,
  OVERVIEW,
  OVERVIEW_WITHOUT_NOTES,
  SESSION_HALF_DAY,
  SESSION_WEEKEND,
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

// ---------------------------------------------------------------- market session (step 9d)

const WARN = "rgb(231, 179, 60)"; // --color-warn #e7b33c
const INK_2 = "rgb(167, 175, 186)"; // --color-ink-2 #a7afba
const secondsAfterAsOf = (s: number) =>
  new Date(new Date(FIXTURE_AS_OF).getTime() + s * 1000);

test("open: shows the countdown to the close, and it ticks without a poll", async ({
  page,
}) => {
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  // 13:46:01 ET; the close is 16:00 ET.
  await expect(topLine(page)).toContainText(
    "Market open, closes in 2 h 13 min",
  );

  await page.clock.setFixedTime(new Date("2026-12-10T18:47:01Z"));
  await expect(topLine(page)).toContainText(
    "Market open, closes in 2 h 12 min",
  );
});

test("open, feed stalled over 60 s: amber '⚠ Delayed.' with the age", async ({
  page,
}) => {
  await page.clock.setFixedTime(secondsAfterAsOf(120));
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  const delayed = topLine(page).locator("p", { hasText: "Delayed." });
  await expect(delayed).toHaveText(
    "⚠ Delayed. Prices as of 13:45:52 ET (2 min ago)",
  );
  await expect(delayed).toHaveCSS("color", WARN);
});

test("exactly 60 s old is not delayed yet", async ({ page }) => {
  await page.clock.setFixedTime(secondsAfterAsOf(60));
  await mockApi(page, OVERVIEW);
  await page.goto("/");

  await expect(topLine(page)).toContainText(
    "Prices as of 13:45:52 ET (1 min ago)",
  );
  await expect(topLine(page)).not.toContainText("Delayed");
});

test("closed over the weekend: neutral text with Monday's open, never amber", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-11T22:00:00Z")); // Fri 17:00 ET
  await mockApi(page, {
    ...OVERVIEW,
    as_of: "2026-12-11T20:59:59Z", // the last trade, 15:59:59 ET
    session: SESSION_WEEKEND,
  });
  await page.goto("/");

  const session = topLine(page).getByText("Market closed, opens Mon 09:30 ET");
  await expect(session).toBeVisible();
  await expect(session).toHaveCSS("color", INK_2);
  await expect(topLine(page)).toContainText(
    "Prices as of 15:59:59 ET (1 h ago)",
  );
  await expect(topLine(page)).not.toContainText("Delayed");
});

test("half day: counts down to the early close, then shows closed without a poll", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-27T17:30:05Z")); // 12:30:05 ET
  await mockApi(page, {
    ...OVERVIEW,
    as_of: "2026-11-27T17:30:00Z",
    session: SESSION_HALF_DAY,
  });
  await page.goto("/");

  await expect(topLine(page)).toContainText("Market open, closes in 29 min");

  await page.clock.setFixedTime(new Date("2026-11-27T18:00:05Z")); // 13:00:05 ET
  await expect(topLine(page)).toContainText("Market closed");
  await expect(topLine(page)).not.toContainText("Market open");
  await expect(topLine(page)).not.toContainText("Delayed");
});

test("session unknown: no session text and no amber, even with old prices", async ({
  page,
}) => {
  await page.clock.setFixedTime(secondsAfterAsOf(600));
  await mockApi(page, { ...OVERVIEW, session: null });
  await page.goto("/");

  await expect(topLine(page)).toContainText(
    "Prices as of 13:45:52 ET (10 min ago)",
  );
  await expect(topLine(page)).not.toContainText("Market");
  await expect(topLine(page)).not.toContainText("Delayed");
});

for (const width of [1200, 1440]) {
  test.describe(`at ${width}×790`, () => {
    test.use({ viewport: { width, height: 790 } });

    const longest = [
      {
        name: "open and delayed",
        now: secondsAfterAsOf(120),
        overview: OVERVIEW,
      },
      {
        name: "closed, prices from an earlier day",
        now: new Date("2026-12-12T15:00:00Z"), // Saturday 10:00 ET
        overview: {
          ...OVERVIEW,
          as_of: "2026-12-11T20:59:59Z",
          session: SESSION_WEEKEND,
        },
      },
    ];

    for (const { name, now, overview } of longest) {
      test(`top line fits on one line (${name}), clear of the notes button`, async ({
        page,
      }) => {
        await page.clock.setFixedTime(now);
        await mockApi(page, overview);
        await page.goto("/");
        await expect(
          page.getByRole("button", { name: "⚠ 2 data notes" }),
        ).toBeVisible();
        await expect(topLine(page)).toContainText("Prices as of");

        const geometry = await topLine(page).evaluate((header) => {
          const items = [...header.children].map((el) => {
            const box = el.getBoundingClientRect();
            const line = parseFloat(getComputedStyle(el).lineHeight);
            return {
              left: box.left,
              right: box.right,
              height: box.height,
              line,
            };
          });
          return {
            fits: header.scrollWidth <= header.clientWidth,
            items: items.sort((a, b) => a.left - b.left),
          };
        });

        expect(geometry.fits).toBe(true);
        for (const item of geometry.items) {
          expect(item.height).toBeLessThan(item.line * 1.5); // one line, no wrap
        }
        for (let k = 1; k < geometry.items.length; k++) {
          expect(geometry.items[k].left).toBeGreaterThanOrEqual(
            geometry.items[k - 1].right,
          ); // no overlap
        }
      });
    }
  });
}
