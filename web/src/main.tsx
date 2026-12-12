// Entry point: draws the app into index.html's #root element.
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./tokens.css";
import "./base.css";
import { restoreTheme } from "./page/theme.ts";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
restoreTheme();
createRoot(root).render(<App />);
