import { defineConfig } from "wxt";
import { HANDOFF_ORIGIN_PATTERN } from "./shared/setupHandoff";

/**
 * M11: pins the extension id (EXTENSION_IDS[0] in shared/setupHandoff.ts) for
 * every unpacked or GitHub install, so the Set up dialog in the user's Sheet
 * can hand it the connection code. Public by design (only the id derives
 * from it). The Chrome Web Store assigns its own key: build that upload with
 * STRIKER_STORE=1, which leaves this out.
 */
const EXTENSION_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjbAOXTydolxFUlgtSnVJT9tJRjvqvkBOAyKKd2U+MiK+mC1X6tEIZX7MMc7jSr9Rmc6on35LNRetMeffLamvW9FJqOWKqYpiiDdihJTj2RIPBO6JJVZTPwGD3QDqAhutDRhL56taR64todF812gvI1yJw83AQXVTi1G78wYaRkoXZl0aUjoBZLXNR8Pbi1z+nzIuhsaVALBvQXjBY4+7PzMPPei6timMSK20wWBs9N6vhjEi4Ci5aFdAbriL0fU1hnSgY/O6Wl9eTrpSxJGfMGxQw/+PeRDGbQTGcbfR4wEa+O+lSIupZbzizMguq/ZwQWZ6KHpd3O4gG2aR6Nc71wIDAQAB";

// https://wxt.dev/api/config.html
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Striker",
    description: "Paced, personalized job-search outreach from your own Gmail.",
    // Minimum permissions (NFR12, NFR18). Per-site host access for research
    // is requested at runtime, one company at a time (FR11, M5 design R2):
    // optional_host_permissions grants nothing at install.
    permissions: ["storage", "sidePanel"],
    optional_host_permissions: ["https://*/*"],
    // M11: the Set up dialog (an Apps Script page) may send the connection
    // code; the extension asks the user before saving it. Not a permission.
    externally_connectable: { matches: [HANDOFF_ORIGIN_PATTERN] },
    ...(process.env.STRIKER_STORE === "1" ? {} : { key: EXTENSION_KEY }),
    // Icons: assets/icon/*.svg, rendered to public/icon/ by scripts/build-icons.py.
    icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
    action: {
      default_title: "Open Striker",
      default_icon: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
    },
  },
});
