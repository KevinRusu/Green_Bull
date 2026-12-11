import type { NextConfig } from "next";

// Where the FastAPI backend listens (README: `uvicorn ... --host 127.0.0.1 --port 8000`).
// Read when Next builds or starts, so `next build` bakes it into the route table.
// Playwright sets it to a closed port: tests can never reach the real API.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // The browser calls /api/... on this server, and Next forwards it to the backend
  // (ADR 0006). One origin for the browser: no CORS, and the backend stays on loopback.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
  },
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
