import { execSync } from "node:child_process";
import { PROFILE_SEED_FILE, SEED_FILE } from "./paths";
import { buildTestCopy } from "../scripts/e2e-test-build.mjs";

/** Makes the test-only copy of the built extension and the seeded storage, once per run. */
export default function globalSetup() {
  buildTestCopy();
  execSync("npx vitest run tests/e2e/seed.dump.test.ts", { env: { ...process.env, SEED_OUT: SEED_FILE, SEED_PROFILE_OUT: PROFILE_SEED_FILE }, stdio: "ignore" });
}
