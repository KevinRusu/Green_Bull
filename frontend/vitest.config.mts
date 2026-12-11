import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pure logic only for now: no browser DOM needed. jsdom and React Testing
    // Library join when components get display rules (step 9).
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
