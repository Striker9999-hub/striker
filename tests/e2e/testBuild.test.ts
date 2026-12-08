/**
 * The TEST-ONLY extension build (scripts/e2e-test-build.mjs) stays separate
 * from the release: its own gitignored folder outside `.output/` (where
 * `wxt zip` packages), a name and marker that say what it is, and extra
 * site access only for the reserved `.example` test sites. The release
 * manifest never gets host_permissions.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildTestCopy, MARKER, RELEASE_DIR, TEST_BUILD_DIR, TEST_BUILD_NAME, TEST_SITES, testManifest } from "../../scripts/e2e-test-build.mjs";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("test-only e2e build", () => {
  it("pre-grants only reserved .example test sites and says it is a test build", () => {
    expect(TEST_SITES.length).toBeGreaterThan(0);
    for (const s of TEST_SITES) expect(s).toMatch(/^https:\/\/\*\.example\/\*$/);
    const m = testManifest({ name: "Striker", version: "1.2.3", permissions: ["storage", "sidePanel"], optional_host_permissions: ["https://*/*"] });
    expect(m.name).toBe(TEST_BUILD_NAME);
    expect(m.name).toMatch(/TEST BUILD.*never publish/i);
    expect(m.version_name).toBe("1.2.3-e2e-test");
    expect(m.host_permissions).toEqual(TEST_SITES);
    expect(m.permissions).toEqual(["storage", "sidePanel"]);
    expect(() => testManifest({ version: "1", host_permissions: ["https://*/*"] })).toThrow();
  });

  it("lives in its own gitignored folder, outside .output where releases are zipped", () => {
    expect(TEST_BUILD_DIR).toBe(".e2e-test-build");
    expect(TEST_BUILD_DIR.startsWith(".output")).toBe(false);
    expect(read(".gitignore").split("\n")).toContain(".e2e-test-build/");
    expect(read("tsconfig.json")).toContain('".e2e-test-build"');
  });

  it("is never packaged or published: no release path mentions it", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    for (const [name, cmd] of Object.entries(pkg.scripts)) if (name !== "e2e") expect(cmd).not.toMatch(/e2e-test-build/);
    expect(pkg.scripts.zip).toBe("wxt zip");
    for (const wf of ["pages.yml", "sender-release.yml"]) expect(read(`.github/workflows/${wf}`)).not.toMatch(/e2e/);
    expect(read("wxt.config.ts")).not.toMatch(/e2e|\.example/);
  });

  it("the release manifest never has host_permissions", () => {
    expect(read("wxt.config.ts")).not.toMatch(/(?<!optional_)host_permissions/);
    const built = join(root, RELEASE_DIR, "manifest.json");
    if (existsSync(built)) {
      const m = JSON.parse(readFileSync(built, "utf8")) as { name: string; host_permissions?: string[] };
      expect(m.name).toBe("Striker");
      expect(m.host_permissions ?? []).toEqual([]);
    }
  });

  it("copies the release build without changing it, and adds the marker", () => {
    const dir = mkdtempSync(join(tmpdir(), "striker-e2e-"));
    mkdirSync(join(dir, RELEASE_DIR), { recursive: true });
    const release = { manifest_version: 3, name: "Striker", version: "0.9.0", optional_host_permissions: ["https://*/*"] };
    writeFileSync(join(dir, RELEASE_DIR, "manifest.json"), JSON.stringify(release));
    writeFileSync(join(dir, RELEASE_DIR, "app.html"), "<!doctype html>");
    const out = buildTestCopy(dir);
    expect(out).toBe(join(dir, TEST_BUILD_DIR));
    expect(JSON.parse(readFileSync(join(dir, RELEASE_DIR, "manifest.json"), "utf8"))).toEqual(release);
    const copy = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { name: string; host_permissions: string[] };
    expect(copy.name).toBe(TEST_BUILD_NAME);
    expect(copy.host_permissions).toEqual(TEST_SITES);
    expect(readFileSync(join(out, MARKER), "utf8")).toMatch(/Never package, upload or publish/);
    expect(existsSync(join(out, "app.html"))).toBe(true);
  });
});
