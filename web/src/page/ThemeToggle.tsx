// The light/dark button. It shows the theme you'd switch to, and follows the system setting until used.
import { useEffect, useState } from "react";
import { MoonIcon, SunIcon } from "../ui/icons.tsx";
import ui from "../ui/ui.module.css";
import { pickTheme, shownTheme, type Theme } from "./theme.ts";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(shownTheme);

  // A system change only shows while nothing is picked; reading it again keeps the icon right.
  useEffect(() => {
    const system = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setTheme(shownTheme());
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);

  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className={ui.iconButton}
      aria-label={`Use ${next} colors`}
      onClick={() => {
        pickTheme(next);
        setTheme(next);
      }}
    >
      {next === "dark" ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
