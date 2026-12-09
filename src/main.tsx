//path: src/main.tsx
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./theme-zayed.css";
import { enregistrerServiceWorker } from "./pwaRegistrar";

createRoot(document.getElementById("root")!).render(
  <App />
);

enregistrerServiceWorker();