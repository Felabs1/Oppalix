// One swap as a trader, through the swap service's HTTP API (P0-6), printed
// step by step. The flow itself is runTrade in trade-client.ts.
//
// Usage: npm run trade -- [whole CKB to spend, default 10] [--pause-before-pay S] [--pause-before-settle S] [--no-pay]
// Needs both nodes and the swap service (npm run service) running.
// The pauses and --no-pay are for testing: they let us stop or restart the service mid-swap.

import { type Channel, readyChannelPair } from "../fiber/channels.ts";
import { nodePubkey, sleep, trader } from "../fiber/fiber.ts";
import { runTrade, type Step, type Trade, TradeStopped, waitForStage } from "../protocol/trade-client.ts";
import { UNIT } from "../units/asset.ts";
import { errorMessage, formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";

const args = process.argv.slice(2);
const seconds = (name: string): number => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : 0);
const spend = args[0] !== undefined && /^\d+$/.test(args[0]) ? BigInt(args[0]) * UNIT : 10n * UNIT;
const pauseBeforePay = seconds("--pause-before-pay");
const pauseBeforeSettle = seconds("--pause-before-settle");
const noPay = args.includes("--no-pay");

const started = Date.now();
const log = (text: string): void => console.log(`[${String(Date.now() - started).padStart(6)} ms] ${text}`);
let before: { ckb: Channel; cwbtc: Channel } | undefined;

async function onStep(step: Step, trade: Trade): Promise<void> {
  if (step === "quoted") {
    log(
      `quote: ${formatAmount(trade.ckbAmount)} CKB for ${trade.cwbtcAmount} cWBTC units (${trade.ckbPerBtc} CKB per BTC, before the spread)`,
    );
    before = await readyChannelPair(trader, trade.makerPubkey);
  } else if (step === "started") {
    log(
      `swap started: H = ${trade.paymentHash}; pay within ${Math.round(((trade.payByMs ?? 0) - Date.now()) / 1000)} s`,
    );
    if (noPay) {
      log("--no-pay: not paying; waiting for the service to cancel");
      const status = await waitForStage(trade.paymentHash, "cancelled", 120_000);
      throw new Error(`the service cancelled: ${status.reason ?? "no reason given"}`);
    }
    if (pauseBeforePay > 0) {
      log(`pausing ${pauseBeforePay} s before paying`);
      await sleep(pauseBeforePay * 1000);
    }
  } else if (step === "paid") {
    log("paid the maker's CKB invoice; waiting for the maker's cWBTC");
  } else if (step === "cwbtc_held") {
    log("the maker's cWBTC is held for us");
    if (pauseBeforeSettle > 0) {
      log(`pausing ${pauseBeforeSettle} s before settling`);
      await sleep(pauseBeforeSettle * 1000);
    }
  } else if (step === "settled") {
    log("settled with P: the cWBTC is ours");
  }
}

let trade: Trade;
try {
  trade = await runTrade(spend, await nodePubkey(trader), onStep);
  const status = await waitForStage(trade.paymentHash, "completed", 60_000);
  log(`the maker settled; the service reports ${status.stage}`);
} catch (err) {
  console.error(`\nSWAP STOPPED: ${errorMessage(err)}`);
  if (err instanceof TradeStopped) console.error(`  ${err.cleanup}`);
  process.exit(1);
}

if (before === undefined) throw new Error("the channel balances weren't read before the swap");
const after = await readyChannelPair(trader, trade.makerPubkey);
const paid = fromHex(before.ckb.local_balance) - fromHex(after.ckb.local_balance);
const received = fromHex(after.cwbtc.local_balance) - fromHex(before.cwbtc.local_balance);
log(`channels: paid ${formatAmount(paid)} CKB, received ${received} cWBTC units`);
if (paid !== trade.ckbAmount || received !== trade.cwbtcAmount) {
  console.error("Balances moved differently from the quote (another swap may have run at the same time).");
  process.exit(1);
}
log("balances moved exactly as quoted");
