#!/usr/bin/env node
/**
 * TEST-ONLY extension build for the Playwright end-to-end tests. NEVER
 * package, upload or publish it.
 *
 * Chrome's site-access prompt can't be answered by Playwright, so this copy
 * of `.output/chrome-mv3` is pre-granted the reserved test sites
 * (`*.example`, RFC 2606: they can never be real sites) through
 * host_permissions. The real build keeps only optional_host_permissions.
 *
 * It lives in its own folder, `.e2e-test-build/` (gitignored, outside
 * `.output/` where `wxt zip` packages the release), is renamed so it can't
 * be mistaken for Striker, and carries a marker file.
 * tests/e2e/testBuild.test.ts checks all of this.
 *
 *   npm run build && node scripts/e2e-test-build.mjs
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE_DIR = ".output/chrome-mv3";
export const TEST_BUILD_DIR = ".e2e-test-build";
export const TEST_SITES = ["https://*.example/*"];
export const TEST_BUILD_NAME = "Striker E2E TEST BUILD (never publish)";
export const MARKER = "E2E-TEST-BUILD-NEVER-PUBLISH.txt";

/** The release manifest with the test sites pre-granted and a name that says what it is. */
export function testManifest(release) {
  if (release.host_permissions?.length) throw new Error("The release manifest must not have host_permissions.");
  return {
    ...release,
    name: TEST_BUILD_NAME,
    description: "Test-only copy for Playwright. Never package or publish.",
    version_name: `${release.version}-e2e-test`,
    host_permissions: [...TEST_SITES],
  };
}

export function buildTestCopy(root = process.cwd()) {
  const from = resolve(root, RELEASE_DIR);
  const to = resolve(root, TEST_BUILD_DIR);
  if (!existsSync(resolve(from, "manifest.json"))) throw new Error("Build the extension first: npm run build");
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  const manifest = JSON.parse(readFileSync(resolve(from, "manifest.json"), "utf8"));
  writeFileSync(resolve(to, "manifest.json"), JSON.stringify(testManifest(manifest), null, 2));
  writeFileSync(resolve(to, MARKER), "Test-only build for Playwright end-to-end tests. Never package, upload or publish.\n");
  return to;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Test-only build written to ${buildTestCopy()}`);
}
