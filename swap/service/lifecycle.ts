// A swap's life inside the swap service (P0-6): the lines it writes to the log
// (D16), how the log is read back into quotes and swaps, and what to do next.
// Plain functions with no network calls; service.ts reads the node and acts.

import { type InvoiceStatus, type PaymentStatus, recoveryAction } from "../maker/recovery.ts";
import type { Quote } from "../pricing/quote.ts";
import { isSide } from "../units/legs.ts";

export type Outcome = "completed" | "cancelled" | "alert";

/** One line of the log. Amounts are decimal strings, because JSON has no bigint. */
export type LogEvent =
  | ({ type: "quote"; at: string } & Omit<Quote, "ckbAmount" | "cwbtcAmount"> & {
        ckbAmount: string;
        cwbtcAmount: string;
      })
  | { type: "swap_started"; at: string; paymentHash: string; quoteId: string; traderInvoice: string; payByMs: number }
  | { type: "invoice_created"; at: string; paymentHash: string; makerInvoice: string }
  | { type: "paying_out"; at: string; paymentHash: string }
  | { type: "finished"; at: string; paymentHash: string; outcome: Outcome; reason: string };

/** A swap as the log describes it. The maker's node is the truth about funds; this is our intent. */
export type Swap = {
  paymentHash: string;
  quoteId: string;
  traderInvoice: string;
  /** The trader must pay the maker's invoice before this time, or the swap is cancelled. */
  payByMs: number;
  makerInvoice: string | undefined;
  /** "paying_out" was logged: the maker may have paid the trader, so it must never pay again. */
  payingOut: boolean;
  outcome: Outcome | undefined;
  reason: string | undefined;
  updatedAt: string;
};

export type Ledger = { quotes: Map<string, Quote>; swaps: Map<string, Swap>; usedQuoteIds: Set<string> };

export function newLedger(): Ledger {
  return { quotes: new Map(), swaps: new Map(), usedQuoteIds: new Set() };
}

export function quoteEvent(quote: Quote, at: string): LogEvent {
  return { type: "quote", at, ...quote, ckbAmount: String(quote.ckbAmount), cwbtcAmount: String(quote.cwbtcAmount) };
}

const EVENT_TYPES = new Set(["quote", "swap_started", "invoice_created", "paying_out", "finished"]);

/** Applies one log line. Only this service writes the log, so a line with a known type is trusted to have its fields. */
export function applyEvent(ledger: Ledger, line: unknown): void {
  const type = typeof line === "object" && line !== null && "type" in line ? line.type : undefined;
  if (typeof type !== "string" || !EVENT_TYPES.has(type)) throw new Error(`unknown log line: ${JSON.stringify(line)}`);
  const event = line as LogEvent;

  if (event.type === "quote") {
    const { type: _type, at: _at, ...quote } = event;
    ledger.quotes.set(quote.quoteId, {
      ...quote,
      side: isSide(quote.side) ? quote.side : "buy", // lines from before selling (D28) were all buys
      ckbAmount: BigInt(quote.ckbAmount),
      cwbtcAmount: BigInt(quote.cwbtcAmount),
    });
    return;
  }

  if (event.type === "swap_started") {
    const { paymentHash, quoteId, traderInvoice, payByMs, at } = event;
    ledger.usedQuoteIds.add(quoteId);
    ledger.swaps.set(paymentHash, {
      paymentHash,
      quoteId,
      traderInvoice,
      payByMs,
      makerInvoice: undefined,
      payingOut: false,
      outcome: undefined,
      reason: undefined,
      updatedAt: at,
    });
    return;
  }

  const swap = ledger.swaps.get(event.paymentHash);

  if (swap === undefined) throw new Error(`log line for a swap that never started: ${JSON.stringify(line)}`);

  swap.updatedAt = event.at;

  if (event.type === "invoice_created") swap.makerInvoice = event.makerInvoice;
  else if (event.type === "paying_out") swap.payingOut = true;
  else {
    swap.outcome = event.outcome;
    swap.reason = event.reason;
  }
}

/** What the maker's node says about a swap. makerInvoice is null if the node has no invoice with this hash. */
export type NodeView = {
  makerInvoice: InvoiceStatus | null;
  makerPayment: PaymentStatus | null;
  /** The maker's payout TLC with this hash is still in one of its channels. */
  outgoingTlcPending: boolean;
};

export type NextStep =
  | { action: "wait" | "pay_out" | "settle" | "cancel"; reason: string }
  | { action: "finish"; outcome: Outcome; reason: string };

/**
 * What the service does next with an unfinished swap, decided from the maker's
 * node, never from memory, so the same answer comes out after a retry or a
 * restart. Two forward rules come first; everything else is D14's table.
 */
export function nextStep(swap: Swap, node: NodeView, nowMs: number): NextStep {
  const { makerInvoice: invoice, makerPayment: payment, outgoingTlcPending: pending } = node;
  if (invoice === null) {
    return swap.makerInvoice === undefined
      ? { action: "finish", outcome: "cancelled", reason: "the maker's invoice was never created" }
      : { action: "finish", outcome: "alert", reason: "the log has the maker's invoice, but its node doesn't" };
  }
  const nothingSent = payment === null && !pending;
  const inWindow = nowMs < swap.payByMs;
  if (invoice === "Open" && nothingSent && inWindow) return { action: "wait", reason: "the trader hasn't paid yet" };
  if (invoice === "Received" && nothingSent) {
    if (swap.payingOut)
      return {
        action: "finish",
        outcome: "alert",
        reason: "a payout was logged but the node has no payment; never pay twice",
      };
    if (inWindow) return { action: "pay_out", reason: "the trader's payment is held" };
  }

  const { action, reason } = recoveryAction({
    makerInvoice: invoice,
    makerPayment: payment,
    outgoingTlcPending: pending,
  });
  if (action === "done") return { action: "finish", outcome: invoice === "Paid" ? "completed" : "cancelled", reason };
  if (action === "alert") return { action: "finish", outcome: "alert", reason };
  return { action, reason };
}

/** Where a swap stands, for the trader app. */
export function swapStage(swap: Swap): Outcome | "awaiting_payment" | "awaiting_settlement" {
  return swap.outcome ?? (swap.payingOut ? "awaiting_settlement" : "awaiting_payment");
}
