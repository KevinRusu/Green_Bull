import { defineConfig, devices } from "@playwright/test";

// A separate port, so a running `pnpm dev` (port 3000) is never mistaken for the build under test.
const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  reporter: "list",
  forbidOnly: !!process.env.CI,
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Test the production build, as Next.js recommends (dev mode adds overlays and is slower).
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // The /api proxy points at a closed port (9, "discard"), baked in by `next build`:
    // even a request the tests forget to mock cannot reach the real backend.
    env: { API_ORIGIN: "http://127.0.0.1:9" },
  },
});
