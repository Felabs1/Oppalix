// Light or dark. The page follows the system setting until the trader picks one with the theme button;
// the pick is kept in this browser and set as data-theme on <html>, which tokens.css reads.
export type Theme = "light" | "dark";

const KEY = "oppalix-theme";
const isTheme = (value: string | null | undefined): value is Theme => value === "light" || value === "dark";

/** The theme showing now. */
export function shownTheme(): Theme {
  const picked = document.documentElement.dataset.theme;
  if (isTheme(picked)) return picked;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Shows a theme and keeps the choice for next time. */
export function pickTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY, theme);
}

/** Puts back a theme picked on an earlier visit. main.tsx calls this before drawing, so nothing flashes. */
export function restoreTheme(): void {
  const kept = localStorage.getItem(KEY);
  if (isTheme(kept)) document.documentElement.dataset.theme = kept;
}
