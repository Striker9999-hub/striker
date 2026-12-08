import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/components/striker.css";
import { followThemeChanges } from "@/utils/theme";
import { App } from "./App";

followThemeChanges();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
