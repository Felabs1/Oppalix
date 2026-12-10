// The trader's side of a swap, through the swap service's HTTP API (P0-6).
// It does what the browser app will do (P1-3), here with our local trader node.
//
// Usage: npm run trade -- [whole CKB to spend, default 10] [--pause-before-pay S] [--pause-before-settle S] [--no-pay]
// Needs both nodes and the swap service (npm run service) running.
// The pauses and --no-pay are for testing: they let us stop or restart the service mid-swap.

import { readyChannelPair } from "../fiber/channels.ts";
import {
  cancelInvoice,
  nodePubkey,
  sleep,
  trader,
  waitFor,
  waitForPaymentSuccess,
  waitForReceived,
} from "../fiber/fiber.ts";
import { newSecret } from "../protocol/checks.ts";
import { checkAndPayCkbInvoice, createCwbtcInvoice, settleCwbtcInvoice } from "../protocol/trader.ts";
import { UNIT } from "../units/asset.ts";
import { formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";

const SERVICE = process.env.SWAP_SERVICE ?? "http://127.0.0.1:8300";

const args = process.argv.slice(2);
const seconds = (name: string): number => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : 0);
const spend = args[0] !== undefined && /^\d+$/.test(args[0]) ? BigInt(args[0]) * UNIT : 10n * UNIT;
const pauseBeforePay = seconds("--pause-before-pay");
const pauseBeforeSettle = seconds("--pause-before-settle");
const noPay = args.includes("--no-pay");

type QuoteReply = { quoteId: string; ckbAmount: string; cwbtcAmount: string; ckbPerBtc: string; makerPubkey: string };
type StartReply = { paymentHash: string; makerInvoice: string; payByMs: number };
type StatusReply = { stage: string; reason?: string };

async function api<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
  const response = await fetch(`${SERVICE}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const reply = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}: ${reply.error ?? "no reason given"}`);
  return reply;
}

function waitForStage(paymentHash: string, stage: string, timeoutMs: number): Promise<StatusReply> {
  return waitFor(
    `the service to report ${stage}`,
    async () => {
      const status = await api<StatusReply>("GET", `/swaps/${paymentHash}`);
      return status.stage === stage ? status : undefined;
    },
    timeoutMs,
  );
}

const started = Date.now();
const log = (text: string): void => console.log(`[${String(Date.now() - started).padStart(6)} ms] ${text}`);

const traderPubkey = await nodePubkey(trader);
const quote = await api<QuoteReply>("POST", "/quotes", { traderPubkey, maxCkb: String(spend) });
const ckbAmount = BigInt(quote.ckbAmount);
const cwbtcAmount = BigInt(quote.cwbtcAmount);
log(
  `quote: ${formatAmount(ckbAmount)} CKB for ${cwbtcAmount} cWBTC units (${quote.ckbPerBtc} CKB per BTC, before the spread)`,
);
const before = await readyChannelPair(trader, quote.makerPubkey);

const { preimage, paymentHash } = newSecret();
const traderInvoice = await createCwbtcInvoice(paymentHash, cwbtcAmount);
let secretRevealed = false;
try {
  const swap = await api<StartReply>("POST", "/swaps", {
    quoteId: quote.quoteId,
    traderInvoice: traderInvoice.invoice_address,
  });
  if (swap.paymentHash !== paymentHash) throw new Error("the service started a swap with a different payment hash");
  log(`swap started: H = ${paymentHash}; pay within ${Math.round((swap.payByMs - Date.now()) / 1000)} s`);

  if (noPay) {
    log("--no-pay: not paying; waiting for the service to cancel");
    const status = await waitForStage(paymentHash, "cancelled", 120_000);
    throw new Error(`the service cancelled: ${status.reason ?? "no reason given"}`);
  }
  if (pauseBeforePay > 0) {
    log(`pausing ${pauseBeforePay} s before paying`);
    await sleep(pauseBeforePay * 1000);
  }
  await checkAndPayCkbInvoice(swap.makerInvoice, { amount: ckbAmount, paymentHash, makerPubkey: quote.makerPubkey });
  log("paid the maker's CKB invoice; waiting for the maker's cWBTC");
  await waitForReceived(trader, trader, paymentHash); // our invoice Received, or our own payment failed
  log("the maker's cWBTC is held for us");

  if (pauseBeforeSettle > 0) {
    log(`pausing ${pauseBeforeSettle} s before settling`);
    await sleep(pauseBeforeSettle * 1000);
  }
  secretRevealed = true;
  await settleCwbtcInvoice(paymentHash, preimage);
  log("settled with P: the cWBTC is ours");
  await waitForPaymentSuccess(trader, paymentHash); // the maker settled its invoice with the P it learned
  const status = await waitForStage(paymentHash, "completed", 60_000);
  log(`the maker settled; the service reports ${status.stage}`);
} catch (err) {
  console.error(`\nSWAP STOPPED: ${(err as Error).message}`);
  if (!secretRevealed) {
    // Without P nobody can complete the swap, so close our own invoice too (PROJECT_STATE: the trader app's job).
    await cancelInvoice(trader, paymentHash).then(
      () => console.error("  cancelled our cWBTC invoice"),
      (e: unknown) => console.error(`  couldn't cancel our cWBTC invoice: ${(e as Error).message}`),
    );
  }
  process.exit(1);
}

const after = await readyChannelPair(trader, quote.makerPubkey);
const paid = fromHex(before.ckb.local_balance) - fromHex(after.ckb.local_balance);
const received = fromHex(after.cwbtc.local_balance) - fromHex(before.cwbtc.local_balance);
log(`channels: paid ${formatAmount(paid)} CKB, received ${received} cWBTC units`);
if (paid !== ckbAmount || received !== cwbtcAmount) {
  console.error("Balances moved differently from the quote (another swap may have run at the same time).");
  process.exit(1);
}
log("balances moved exactly as quoted");
