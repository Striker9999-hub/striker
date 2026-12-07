import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

/** `npm run bench:ai` only (docs/ai-providers-design.md §15): real network calls, never part of `npm test`. */
export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    include: ["bench/**/*.bench-ai.ts"],
    environment: "jsdom", // siteReader parses pages with DOMParser
    testTimeout: 60 * 60_000,
    hookTimeout: 60_000,
  },
});
