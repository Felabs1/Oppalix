// Which page shows: trading, or your profile at #profile (Felix, 2026-12-14). It's kept in the address's
// hash, so it needs no router package or server setup, and the browser's Back button returns to trading.
// Any other hash is the trading page: "Back to trading" links to #top, which also scrolls to the top.
import { useSyncExternalStore } from "react";

export type View = "trade" | "profile";
export const PROFILE_HASH = "#profile";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const current = (): View => (window.location.hash === PROFILE_HASH ? "profile" : "trade");

export const useView = (): View => useSyncExternalStore(subscribe, current);
