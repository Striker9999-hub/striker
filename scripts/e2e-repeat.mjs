#!/usr/bin/env node
/**
 * Runs the whole Playwright suite N times in a row (default 10) and stops
 * at the first failing run (UX redesign §11.4). Build first:
 *   npm run build && npm run build:gas && node scripts/e2e-repeat.mjs 10
 */
import { spawnSync } from "node:child_process";

const runs = Number(process.argv[2] ?? 10);
for (let i = 1; i <= runs; i++) {
  const r = spawnSync("npx", ["playwright", "test", "--reporter=dot"], { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`Run ${i} of ${runs} failed.`);
    process.exit(1);
  }
  console.log(`Run ${i} of ${runs} passed.`);
}
