/** Types for scripts/e2e-test-build.mjs (the TEST-ONLY extension build). */
export const RELEASE_DIR: string;
export const TEST_BUILD_DIR: string;
export const TEST_SITES: string[];
export const TEST_BUILD_NAME: string;
export const MARKER: string;
export function testManifest<T extends { version?: string; host_permissions?: string[] }>(release: T): T & { name: string; description: string; version_name: string; host_permissions: string[] };
export function buildTestCopy(root?: string): string;
