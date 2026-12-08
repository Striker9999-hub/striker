import { resolve } from "node:path";

/** The TEST-ONLY build (scripts/e2e-test-build.mjs), never the release build. */
export const EXTENSION_DIR = resolve(".e2e-test-build");
export const SEED_FILE = resolve(".e2e-test-build-seed.json");
/** Setup done, Your email and the AI key filled in, no contacts: for the click-through. */
export const PROFILE_SEED_FILE = resolve(".e2e-test-build-profile-seed.json");
