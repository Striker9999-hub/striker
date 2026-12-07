import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@/screens/AppShell";
import "@/components/striker.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
