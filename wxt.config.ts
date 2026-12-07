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
    // Icons: assets/icon/*.svg, rendered to public/icon/ by scripts/build-icons.py.
    icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
    action: {
      default_title: "Open Striker",
      default_icon: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
    },
  },
});
