import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

// NOTE: no React.StrictMode on purpose — its dev-only double-mount tears down the async PixiJS
// Application mid-init and leaves a black canvas.
createRoot(document.getElementById("root")!).render(<App />);
