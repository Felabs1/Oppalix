// The swap service's log file (D16): one JSON object per line, written and
// flushed to disk before the service acts on it, and read back on start.
// This file only reads and writes lines; lifecycle.ts gives them meaning.

import { appendFileSync, existsSync, mkdirSync, readFileSync, truncateSync } from "node:fs";
import { dirname } from "node:path";

const NEWLINE = 0x0a; // never part of a multi-byte UTF-8 character, so safe to search for in bytes

/** What loadLog found: every complete line in order, and whether a cut-off last line was removed. */
export type LoadedLog = { lines: unknown[]; droppedLastLine: boolean };

/**
 * Reads the log, creating its folder if needed. A last line that has no newline
 * or isn't valid JSON was cut off by a crash: its action never happened (we
 * write before acting), so it's removed from the file, and the next append
 * starts on a clean line. A bad line anywhere else means the file is damaged.
 */
export function loadLog(path: string): LoadedLog {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) return { lines: [], droppedLastLine: false };

  const bytes = readFileSync(path);
  let end = bytes.lastIndexOf(NEWLINE) + 1; // just past the last complete line
  let droppedLastLine = end < bytes.length;
  const texts = bytes.subarray(0, end).toString("utf8").split("\n").slice(0, -1);

  const lines: unknown[] = [];
  for (const [i, text] of texts.entries()) {
    try {
      lines.push(JSON.parse(text));
    } catch {
      if (i < texts.length - 1) throw new Error(`${path} is damaged at line ${i + 1}; fix it by hand before starting`);
      end -= Buffer.byteLength(`${text}\n`);
      droppedLastLine = true;
    }
  }
  if (droppedLastLine) truncateSync(path, end);
  return { lines, droppedLastLine };
}

/** Appends one line and flushes it to disk before returning (Node's `flush` option). */
export function appendToLog(path: string, value: object): void {
  appendFileSync(path, `${JSON.stringify(value)}\n`, { flush: true });
}
