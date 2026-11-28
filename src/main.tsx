import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PrimeReactProvider } from "primereact/api";
import "primereact/resources/primereact.min.css";
import "./index.css";
import App from "./App.tsx";

// Same theme switch as nidleweb-react (data-theme on <html>), following the OS
// preference until a theme toggle exists in the UI phase.
const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
document.documentElement.setAttribute("data-theme", prefersDark ? "dark" : "light");

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

createRoot(root).render(
  <StrictMode>
    <PrimeReactProvider>
      <App />
    </PrimeReactProvider>
  </StrictMode>,
);
