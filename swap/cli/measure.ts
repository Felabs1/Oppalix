// P0-7: measures swaps through the swap service (D19). Every swap spends 1 CKB.
// A sequential round runs its swaps one after another; a burst starts them all
// at once. A held round also starts them all at once, but each swap waits after
// receiving its cWBTC until every other swap has too (or failed, or 30 s passed),
// so they're all in flight together: the way to reach Fiber's limit of 125
// in-flight TLCs per channel, or pass it. Its swap times include that wait.
//
// Usage: npm run measure -- [--sequential N] [--bursts 10,25,50] [--held 126]
// Needs both nodes and the swap service running, and no other swaps meanwhile.
// Prints a summary per round and saves every swap's timings to data/measure-<time>.json.

import { mkdirSync, writeFileSync } from "node:fs";
import { readyChannelPair } from "../fiber/channels.ts";
import { maker, nodePubkey, trader, waitFor } from "../fiber/fiber.ts";
import { heldTlcDirection } from "../maker/recovery.ts";
import { type Barrier, barrier } from "../measure/barrier.ts";
import { countOf, type SwapRecord, summarizeRound, summaryLines } from "../measure/summary.ts";
import { MIN_SWAP_CKB } from "../pricing/quote.ts";
import { getSwapStatus, runTrade, TradeStopped } from "../protocol/trade-client.ts";
import { errorMessage, formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";

const args = process.argv.slice(2);
const option = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sequential = Number(option("--sequential") ?? 0);
const sizes = (name: string): number[] => (option(name) ?? "").split(",").filter(Boolean).map(Number);
const bursts = sizes("--bursts");
const held = sizes("--held");
const HOLD_LIMIT_MS = 30_000;
if (
  ![sequential, ...bursts, ...held].every((n) => Number.isInteger(n) && n >= 0) ||
  sequential + bursts.length + held.length === 0
) {
  console.error("Usage: npm run measure -- [--sequential N] [--bursts 10,25,50] [--held 126]");
  process.exit(1);
}

const traderPubkey = await nodePubkey(trader);
const makerPubkey = await nodePubkey(maker);

/** One swap, timed at each step. With `hold`, it waits there once its cWBTC is held. */
async function measureSwap(hold?: Barrier): Promise<SwapRecord> {
  const start = performance.now();
  const record: SwapRecord = { at: {} };
  let arrived = false;
  try {
    await runTrade({ side: "buy", maxCkb: MIN_SWAP_CKB }, traderPubkey, async (step, trade) => {
      record.at[step] = Math.round(performance.now() - start);
      record.paymentHash = trade.paymentHash;
      record.ckbAmount = trade.ckbAmount;
      record.cwbtcAmount = trade.cwbtcAmount;
      if (step === "payout_held" && hold) {
        arrived = true;
        await hold.arrive();
      }
    });
  } catch (err) {
    record.error = errorMessage(err);
    if (err instanceof TradeStopped) record.cleanup = err.cleanup;
  }
  if (hold && !arrived) hold.leave();
  return record;
}

/**
 * Waits up to 2 min until no TLC of the round still holds funds and the service
 * has finished every swap (it logs "completed" up to one poll after the trader
 * sees it). Returns what's still held or unfinished if that takes longer.
 */
async function roundEnd(hashes: string[]): Promise<{ tlcsLeft: number; serviceStages: Record<string, number> }> {
  const read = async () => {
    const { ckb, cwbtc } = await readyChannelPair(trader, makerPubkey);
    const tlcs = [...ckb.pending_tlcs, ...cwbtc.pending_tlcs];
    const tlcsLeft = tlcs.filter((t) => hashes.includes(t.payment_hash) && heldTlcDirection(t.status) !== null).length;
    const stages = await Promise.all(hashes.map(async (hash) => (await getSwapStatus(hash)).stage));
    return { tlcsLeft, serviceStages: countOf(stages) };
  };
  const finished = (state: Awaited<ReturnType<typeof read>>): boolean =>
    state.tlcsLeft === 0 && Object.keys(state.serviceStages).every((stage) => !stage.startsWith("awaiting"));
  return waitFor(
    "the round to finish",
    async () => {
      const state = await read();
      return finished(state) ? state : undefined;
    },
    120_000,
  ).catch(read);
}

async function runRound(name: string, size: number, mode: "sequential" | "burst" | "held") {
  const before = await readyChannelPair(trader, makerPubkey);
  const hold = mode === "held" ? barrier(size, HOLD_LIMIT_MS) : undefined;
  const start = performance.now();
  const records: SwapRecord[] = [];
  if (mode === "sequential") for (let i = 0; i < size; i++) records.push(await measureSwap());
  else records.push(...(await Promise.all(Array.from({ length: size }, () => measureSwap(hold)))));
  const wallMs = performance.now() - start;

  const left = await roundEnd(records.flatMap((r) => (r.paymentHash === undefined ? [] : [r.paymentHash])));
  const after = await readyChannelPair(trader, makerPubkey);
  const summary = summarizeRound(name, records, {
    wallMs,
    paidCkb: fromHex(before.ckb.local_balance) - fromHex(after.ckb.local_balance),
    receivedCwbtc: fromHex(after.cwbtc.local_balance) - fromHex(before.cwbtc.local_balance),
    ...left,
  });
  console.log(`\n${summaryLines(summary).join("\n")}`);
  const heldTogether = hold ? await hold.opened : undefined;
  if (heldTogether !== undefined)
    console.log(`  held their cWBTC together before settling: ${heldTogether} of ${size}`);
  return { summary, heldTogether, records };
}

const rounds = [];
if (sequential > 0) rounds.push(await runRound(`sequential ×${sequential}`, sequential, "sequential"));
for (const size of bursts) rounds.push(await runRound(`burst of ${size}`, size, "burst"));
for (const size of held) rounds.push(await runRound(`held round of ${size}`, size, "held"));

mkdirSync("data", { recursive: true });
const file = `data/measure-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
const json = JSON.stringify({ swapCkb: formatAmount(MIN_SWAP_CKB), rounds }, (_key, value: unknown) =>
  typeof value === "bigint" ? value.toString() : value,
);
writeFileSync(file, `${json}\n`);
console.log(`\nSaved every swap's timings to ${file}`);
