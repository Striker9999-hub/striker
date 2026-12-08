import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { SEED_FILE, EXTENSION_DIR } from "./paths";

/** Needs the built extension; writes the seeded storage once per run. */
export default function globalSetup() {
  if (!existsSync(`${EXTENSION_DIR}/manifest.json`)) throw new Error("Build the extension first: npm run build");
  execSync("npx vitest run tests/e2e/seed.dump.test.ts", { env: { ...process.env, SEED_OUT: SEED_FILE }, stdio: "ignore" });
}
