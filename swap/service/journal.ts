// The swap service's memory: every quote and swap, rebuilt from the log file
// on start (D16) and kept in step with it. Each change is written to disk
// before it's applied, so memory is never ahead of the log.

import { applyEvent, type LogEvent, newLedger } from "./lifecycle.ts";
import { appendToLog, loadLog } from "./store.ts";

const LOG_PATH = process.env.SWAP_LOG ?? "data/swaps.log";

export const ledger = newLedger();

/** Reads the log into the ledger. Throws if the log is damaged (store.ts). */
export function openJournal(): { droppedLastLine: boolean } {
  const { lines, droppedLastLine } = loadLog(LOG_PATH);
  for (const line of lines) applyEvent(ledger, line);
  return { droppedLastLine };
}

/** Writes one line to the log, flushed to disk, then applies it to the ledger. */
export function record(event: LogEvent): void {
  appendToLog(LOG_PATH, event);
  applyEvent(ledger, event);
}
