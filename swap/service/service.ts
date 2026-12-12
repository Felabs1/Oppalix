// The maker's swap service (P0-6): what the HTTP API asks for. It quotes,
// starts swaps (steps 3 and 4), and reports where a swap stands. runner.ts
// does the rest of each swap; journal.ts keeps the log.

import { randomUUID } from "node:crypto";
import { cannotCarry, readyChannels } from "../fiber/channels.ts";
import { getInvoiceStatus, maker, nodePubkey, parseInvoice } from "../fiber/fiber.ts";
import { RpcError } from "../fiber/rpc.ts";
import { checkTraderInvoice, createMakerInvoice } from "../maker/maker.ts";
import { currentPrices, startPriceFeed } from "../pricing/price.ts";
import { ckbPerBtc, priceAsk, QUOTE_TTL_MS, type Quote, type QuoteAsk, quoteProblem } from "../pricing/quote.ts";
import { errorMessage } from "../units/format.ts";
import { amountOf, legs } from "../units/legs.ts";
import { ledger, openJournal, record } from "./journal.ts";
import { quoteEvent, swapStage } from "./lifecycle.ts";
import { drive, lastError } from "./runner.ts";

export const PAYMENT_WINDOW_MS = 60_000; // the trader must pay the maker's invoice within this

export type ErrorCode = "bad_request" | "not_found" | "conflict" | "gone" | "unavailable";

/** A request the service turns down. server.ts maps the code to an HTTP status. */
export class ServiceError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
  }
}

let makerPubkey = "";

/** Loads the log, starts the price feed, and resumes every unfinished swap. */
export async function startService(): Promise<{ swaps: number; resumed: number; droppedLastLine: boolean }> {
  const { droppedLastLine } = openJournal();
  makerPubkey = await nodePubkey(maker);
  startPriceFeed();
  const unfinished = [...ledger.swaps.values()].filter((swap) => swap.outcome === undefined);
  for (const swap of unfinished) drive(swap.paymentHash);
  return { swaps: ledger.swaps.size, resumed: unfinished.length, droppedLastLine };
}

/** A quote for a buy or a sell, if both channels can carry it. */
export async function requestQuote(traderPubkey: string, ask: QuoteAsk): Promise<Quote & { makerPubkey: string }> {
  let prices: ReturnType<typeof currentPrices>;
  try {
    prices = currentPrices(Date.now());
  } catch (err) {
    throw new ServiceError("unavailable", errorMessage(err));
  }
  const priced = priceAsk(prices, ask);
  const { ckbAmount, cwbtcAmount, problems } = priced;
  if (problems.length > 0) throw new ServiceError("bad_request", problems.join("; "));

  const cannot = cannotCarry(await readyChannels(maker, traderPubkey), legs(ask.side), priced);
  if (cannot !== undefined) throw new ServiceError("conflict", cannot);

  const quote: Quote = {
    quoteId: randomUUID(),
    traderPubkey,
    side: ask.side,
    ckbAmount,
    cwbtcAmount,
    ckbPerBtc: ckbPerBtc(prices),
    expiresAtMs: Date.now() + QUOTE_TTL_MS,
  };
  record(quoteEvent(quote, new Date().toISOString()));
  return { ...quote, makerPubkey };
}

type Started = { paymentHash: string; makerInvoice: string; payByMs: number };
let startQueue: Promise<unknown> = Promise.resolve();

/**
 * Steps 3 and 4. Swaps start one at a time, so two requests can't use the
 * same quote or payment hash at once. Each start takes a few milliseconds.
 */
export function startSwap(quoteId: string, traderInvoice: string): Promise<Started> {
  const started = startQueue.then(() => startNow(quoteId, traderInvoice));
  startQueue = started.then(
    () => undefined,
    () => undefined, // this caller gets the error through `started`; the queue moves on
  );
  return started;
}

async function startNow(quoteId: string, traderInvoice: string): Promise<Started> {
  const quote = ledger.quotes.get(quoteId);
  const problem = quoteProblem(quote, ledger.usedQuoteIds.has(quoteId), Date.now());
  if (problem === "unknown" || quote === undefined) throw new ServiceError("not_found", "unknown quote");
  if (problem === "used") throw new ServiceError("conflict", "this quote was already used");
  if (problem === "expired") throw new ServiceError("gone", "this quote has expired; ask for a new one");

  let paymentHash: string;
  try {
    paymentHash = (await parseInvoice(maker, traderInvoice)).data.payment_hash;
    await checkTraderInvoice(traderInvoice, {
      side: quote.side,
      amount: amountOf(legs(quote.side).traderGets, quote),
      paymentHash,
      traderPubkey: quote.traderPubkey,
    });
  } catch (err) {
    if (err instanceof RpcError && err.code === undefined) throw err; // the node didn't answer: not the trader's fault
    throw new ServiceError("bad_request", errorMessage(err));
  }
  // Fiber's docs: invoice creation isn't idempotent, so never create a second invoice for a hash.
  if (ledger.swaps.has(paymentHash) || (await getInvoiceStatus(maker, paymentHash)) !== null)
    throw new ServiceError("conflict", "this payment hash is already in use");

  const payByMs = Date.now() + PAYMENT_WINDOW_MS;
  record({ type: "swap_started", at: new Date().toISOString(), paymentHash, quoteId, traderInvoice, payByMs });
  try {
    const { invoice_address: makerInvoice } = await createMakerInvoice(
      paymentHash,
      quote.side,
      amountOf(legs(quote.side).traderPays, quote),
    );
    record({ type: "invoice_created", at: new Date().toISOString(), paymentHash, makerInvoice });
    return { paymentHash, makerInvoice, payByMs };
  } finally {
    drive(paymentHash); // even if creating the invoice failed: the loop finds out and cleans up
  }
}

/** Where a swap stands, for the trader app. */
export function swapStatus(paymentHash: string): Record<string, unknown> {
  const swap = ledger.swaps.get(paymentHash);
  if (swap === undefined) throw new ServiceError("not_found", "unknown swap");
  const quote = ledger.quotes.get(swap.quoteId);
  return {
    paymentHash,
    side: quote?.side,
    stage: swapStage(swap),
    ckbAmount: quote?.ckbAmount,
    cwbtcAmount: quote?.cwbtcAmount,
    payByMs: swap.payByMs,
    reason: swap.reason,
    lastError: lastError(paymentHash),
    updatedAt: swap.updatedAt,
  };
}
