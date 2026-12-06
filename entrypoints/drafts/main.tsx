import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/components/striker.css";
import { DraftsApp } from "./DraftsApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DraftsApp />
  </StrictMode>,
);
