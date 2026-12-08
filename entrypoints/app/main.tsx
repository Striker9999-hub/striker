import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@/screens/AppShell";
import "@/components/striker.css";
import { followThemeChanges } from "@/utils/theme";

followThemeChanges();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
