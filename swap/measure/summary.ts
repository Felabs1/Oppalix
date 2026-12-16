// The summary of one P0-7 round (D19): how many swaps completed, swaps per
// second, median and p95 swap time, each stage's median, failures by reason,
// and whether the channel balances moved exactly by the completed quotes.
// Pure: cli/measure.ts runs the swaps and reads the nodes; this only counts.

import type { Step } from "../protocol/trade-client.ts";
import { formatAmount } from "../units/format.ts";
import { percentile } from "./stats.ts";

/** One swap of a round. `at` holds when each step finished, in ms after the swap started. */
export type SwapRecord = {
  paymentHash?: string;
  ckbAmount?: bigint;
  cwbtcAmount?: bigint;
  at: Partial<Record<Step, number>>;
  error?: string;
  cleanup?: string;
};

/** What cli/measure.ts reads after a round: its duration, the trader's balance changes, what's left. */
export type RoundEnd = {
  wallMs: number;
  paidCkb: bigint;
  receivedCwbtc: bigint;
  tlcsLeft: number;
  serviceStages: Record<string, number>;
};

// Each stage runs from the previous step to this one (docs/ARCHITECTURE.md, "Swap flow").
const STAGES: [string, Step | undefined, Step][] = [
  ["quote and start (steps 1-4)", undefined, "started"],
  ["trader pays (5)", "started", "paid"],
  ["maker pays out (6)", "paid", "payout_held"],
  ["trader settles (7)", "payout_held", "settled"],
  ["maker settles (8)", "settled", "completed"],
];

/** How many times each distinct item appears. */
export function countOf(items: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[item] = (counts[item] ?? 0) + 1;
  return counts;
}

export function summarizeRound(round: string, records: SwapRecord[], end: RoundEnd) {
  const done = records.filter((r) => r.at.completed !== undefined);
  const durations = (from: Step | undefined, to: Step): number[] =>
    done.map((r) => (r.at[to] ?? 0) - (from === undefined ? 0 : (r.at[from] ?? 0)));
  const median = (from: Step | undefined, to: Step): number | null =>
    done.length > 0 ? percentile(durations(from, to), 50) : null;
  const quotedCkb = done.reduce((sum, r) => sum + (r.ckbAmount ?? 0n), 0n);
  const quotedCwbtc = done.reduce((sum, r) => sum + (r.cwbtcAmount ?? 0n), 0n);
  return {
    round,
    swaps: records.length,
    completed: done.length,
    wallMs: Math.round(end.wallMs),
    swapsPerSecond: Number((done.length / (end.wallMs / 1000)).toFixed(2)),
    medianMs: median(undefined, "completed"),
    p95Ms: done.length > 0 ? percentile(durations(undefined, "completed"), 95) : null,
    stageMedianMs: Object.fromEntries(STAGES.map(([label, from, to]) => [label, median(from, to)])),
    failures: countOf(records.flatMap((r) => (r.error === undefined ? [] : [r.error]))),
    serviceStages: end.serviceStages,
    tlcsLeft: end.tlcsLeft,
    balancesExact: end.paidCkb === quotedCkb && end.receivedCwbtc === quotedCwbtc,
    balances: `paid ${formatAmount(end.paidCkb)} CKB (quoted ${formatAmount(quotedCkb)}), received ${end.receivedCwbtc} cWBTC units (quoted ${quotedCwbtc})`,
  };
}

export type RoundSummary = ReturnType<typeof summarizeRound>;

/** The summary as lines for the terminal. */
export function summaryLines(s: RoundSummary): string[] {
  const secs = (ms: number | null): string => (ms === null ? "-" : `${(ms / 1000).toFixed(2)} s`);
  const latency = s.completed > 0 ? `median ${secs(s.medianMs)}, p95 ${secs(s.p95Ms)}` : "no swap completed";
  return [
    `${s.round}: ${s.completed} of ${s.swaps} completed in ${secs(s.wallMs)} (${s.swapsPerSecond} swaps/s); ${latency}`,
    ...Object.entries(s.stageMedianMs).map(([label, ms]) => `  ${label.padEnd(28)} median ${ms ?? "-"} ms`),
    ...Object.entries(s.failures).map(([reason, n]) => `  FAILED ×${n}: ${reason}`),
    `  service reports ${JSON.stringify(s.serviceStages)} | TLCs still held: ${s.tlcsLeft}`,
    `  balances ${s.balancesExact ? "moved exactly as quoted" : "DIFFER from the quotes"}: ${s.balances}`,
  ];
}
