import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/components/striker.css";
import { CampaignApp } from "./CampaignApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CampaignApp />
  </StrictMode>,
);
