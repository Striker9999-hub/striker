import { defineConfig } from "wxt";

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
    action: { default_title: "Open Striker" },
  },
});
