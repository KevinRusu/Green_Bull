import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Stop `next dev` and `next build` from writing AGENTS.md (instructions for AI
  // coding agents). Agent instructions for this repo live in CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: {
    rules: {
      // Tailwind CSS v4 runs as a Turbopack loader on our CSS (no PostCSS step).
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
