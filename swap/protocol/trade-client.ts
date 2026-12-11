// The trader's side of a swap through the swap service's HTTP API (P0-6): the
// trader's steps 1, 2, 5 and 7 on its own node, while the service does the
// maker's. trade.ts runs one and prints it; measure.ts runs many at once (P0-7).
// The browser app will do the same through fiber-js (P1-3).

import { cancelInvoice, trader, waitFor, waitForPaymentSuccess, waitForReceived } from "../fiber/fiber.ts";
import { errorMessage } from "../units/format.ts";
import { newSecret } from "./checks.ts";
import { checkAndPayCkbInvoice, createCwbtcInvoice, settleCwbtcInvoice } from "./trader.ts";

const SERVICE = process.env.SWAP_SERVICE ?? "http://127.0.0.1:8300";

/** The steps a trade reports, in order. "completed" means the maker settled too. */
export type Step = "quoted" | "started" | "paid" | "cwbtc_held" | "settled" | "completed";

/** What the trade knows so far. `payByMs` is set from "started" on. */
export type Trade = {
  paymentHash: string;
  ckbAmount: bigint;
  cwbtcAmount: bigint;
  ckbPerBtc: string;
  makerPubkey: string;
  payByMs: number | undefined;
};

/** A trade that stopped after the swap started. `cleanup` says what happened to the trader's own invoice. */
export class TradeStopped extends Error {
  readonly cleanup: string;
  constructor(reason: string, cleanup: string) {
    super(reason);
    this.name = "TradeStopped";
    this.cleanup = cleanup;
  }
}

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

/** Where the service says the swap stands. */
export function getSwapStatus(paymentHash: string): Promise<StatusReply> {
  return api<StatusReply>("GET", `/swaps/${paymentHash}`);
}

/** Waits until the service reports `stage` for the swap. */
export function waitForStage(paymentHash: string, stage: string, timeoutMs: number): Promise<StatusReply> {
  return waitFor(
    `the service to report ${stage}`,
    async () => {
      const status = await getSwapStatus(paymentHash);
      return status.stage === stage ? status : undefined;
    },
    timeoutMs,
  );
}

/**
 * One swap, spending up to `maxCkb` shannons on cWBTC. `onStep` is awaited after
 * each step, so the caller can log, time or pause there. If it throws, the trade
 * stops as if that step had failed.
 */
export async function runTrade(
  maxCkb: bigint,
  traderPubkey: string,
  onStep: (step: Step, trade: Trade) => void | Promise<void>,
): Promise<Trade> {
  const { preimage, paymentHash } = newSecret();
  const quote = await api<QuoteReply>("POST", "/quotes", { traderPubkey, maxCkb: String(maxCkb) });
  const trade: Trade = {
    paymentHash,
    ckbAmount: BigInt(quote.ckbAmount),
    cwbtcAmount: BigInt(quote.cwbtcAmount),
    ckbPerBtc: quote.ckbPerBtc,
    makerPubkey: quote.makerPubkey,
    payByMs: undefined,
  };
  await onStep("quoted", trade);

  const ownInvoice = await createCwbtcInvoice(paymentHash, trade.cwbtcAmount);
  let secretRevealed = false;
  try {
    const swap = await api<StartReply>("POST", "/swaps", {
      quoteId: quote.quoteId,
      traderInvoice: ownInvoice.invoice_address,
    });
    if (swap.paymentHash !== paymentHash) throw new Error("the service started a swap with a different payment hash");
    trade.payByMs = swap.payByMs;
    await onStep("started", trade);
    await checkAndPayCkbInvoice(swap.makerInvoice, {
      amount: trade.ckbAmount,
      paymentHash,
      makerPubkey: trade.makerPubkey,
    });
    await onStep("paid", trade);
    await waitForReceived(trader, trader, paymentHash); // our invoice Received, or our own payment failed
    await onStep("cwbtc_held", trade);
    secretRevealed = true;
    await settleCwbtcInvoice(paymentHash, preimage);
    await onStep("settled", trade);
    await waitForPaymentSuccess(trader, paymentHash); // the maker settled its invoice with the P it learned
    await onStep("completed", trade);
    return trade;
  } catch (err) {
    const cleanup = secretRevealed
      ? "kept our cWBTC invoice: P was already revealed"
      : await cancelOwnInvoice(paymentHash);
    throw new TradeStopped(errorMessage(err), cleanup);
  }
}

/** Without P nobody can complete the swap, so the trader closes its own invoice too (PROJECT_STATE, P0-4). */
async function cancelOwnInvoice(paymentHash: string): Promise<string> {
  try {
    await cancelInvoice(trader, paymentHash);
    return "cancelled our cWBTC invoice";
  } catch (err) {
    return `couldn't cancel our cWBTC invoice: ${errorMessage(err)}`;
  }
}
