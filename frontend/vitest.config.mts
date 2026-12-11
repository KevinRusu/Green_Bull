import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pure logic only: no browser DOM needed. Components stay thin and Playwright
    // checks their rendering; React Testing Library joins with the first component
    // that has behaviour of its own (ADR 0007).
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
