import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./palette.css";
import "./looks.css";
import "./shell/shell.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
