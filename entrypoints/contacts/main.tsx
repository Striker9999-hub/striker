import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/components/striker.css";
import { ContactsApp } from "./ContactsApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ContactsApp />
  </StrictMode>,
);
