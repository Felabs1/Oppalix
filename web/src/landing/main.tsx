// Entry point of the landing page (index.html, D38). It loads no Fiber node and no wallet, so it opens fast;
// the app itself is at /app/ (app/index.html and ../main.tsx).
import { createRoot } from "react-dom/client";
import "../tokens.css";
import "../base.css";
import { restoreTheme } from "../page/theme.ts";
import { Landing } from "./Landing.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
restoreTheme();
createRoot(root).render(<Landing />);
