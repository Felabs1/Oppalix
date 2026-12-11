// Runs `check` every `everyMs` milliseconds, or not at all while `everyMs` is undefined. Errors are left
// to the next run: the panels using this show what the last successful check found.
import { useEffect } from "react";

export function useEvery(everyMs: number | undefined, check: () => Promise<void>): void {
  useEffect(() => {
    if (everyMs === undefined) return;
    const timer = setInterval(() => check().catch(() => undefined), everyMs);
    return () => clearInterval(timer);
  }, [everyMs, check]);
}
