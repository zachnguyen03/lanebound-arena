import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PhoneCareerRoot } from "./phone/PhoneCareerRoot";
import "./vendor/tokens.css";
import "./vendor/tokens-cards-arena.css";
import "./vendor/base.css";
import "./fonts-shell.css";
import "./app.css";
import "./phone/phone-shell.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PhoneCareerRoot />
  </StrictMode>,
);
