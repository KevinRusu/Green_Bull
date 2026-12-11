import type { Page } from "@playwright/test";
import type { MarketOverview } from "../src/lib/api/overview";

/**
 * Answer the dashboard's API calls inside the browser, before they reach the Next
 * server: tests never touch the real backend or Alpaca data (ARCHITECTURE.md §5).
 * (playwright.config.ts also points the proxy at a closed port, as a second guard.)
 *
 * `overview` is the response body, or "down" for a backend that does not answer
 * (the Next proxy then returns 500). Any other /api/ call fails, so an unmocked
 * endpoint shows up as a test failure instead of reaching a real server.
 */
export async function mockApi(page: Page, overview: MarketOverview | "down") {
  await page.route("**/api/**", (route) => route.fulfill({ status: 599 }));
  await page.route("**/api/market/overview", (route) =>
    overview === "down"
      ? route.fulfill({ status: 500, body: "Internal Server Error" })
      : route.fulfill({ json: overview }),
  );
}
