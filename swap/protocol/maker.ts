// The maker's side of a swap: steps 3, 4, 6 and 8 of ARCHITECTURE.md, "Swap flow".
// Each function does one step on the maker's node and returns what it learned;
// the caller prints it. run-swap.ts, recover.ts and the swap service call these.

import { findTlc } from "../fiber/channels.ts";
import {
  getInvoice,
  getPayment,
  type InvoiceResult,
  maker,
  parseInvoice,
  settleInvoice,
  waitFor,
} from "../fiber/fiber.ts";
import { CWBTC, TESTNET_CURRENCY } from "../units/asset.ts";
import { fromHex, toHex } from "../units/hex.ts";
import { assertNoProblems, checkInvoice, finalExpiryDeltaMs, type Invoice, invoiceExpiresAtMs } from "./checks.ts";
import { checkPreimage } from "./secret.ts";
import {
  checkExpiryOrder,
  MAKER_FINAL_EXPIRY_MS,
  MAKER_INVOICE_EXPIRY_S,
  MAKER_MAX_TRADER_FINAL_MS,
  MINUTE,
  makerDeadlineMs,
  outgoingLockLimit,
} from "./timing.ts";

/** Step 3: checks the trader's cWBTC invoice is exactly what was agreed. Returns it as parsed. */
export async function checkCwbtcInvoice(
  address: string,
  agreed: { amount: bigint; paymentHash: string; traderPubkey: string },
): Promise<Invoice> {
  const seen = await parseInvoice(maker, address);
  assertNoProblems(
    "maker's check of the trader's invoice",
    checkInvoice(seen, {
      amount: agreed.amount,
      asset: CWBTC,
      paymentHash: agreed.paymentHash,
      payee: agreed.traderPubkey,
      maxFinalExpiryDeltaMs: MAKER_MAX_TRADER_FINAL_MS,
      minRemainingMs: 30n * MINUTE,
      nowMs: BigInt(Date.now()),
    }),
  );
  return seen;
}

/** Step 4: a hold invoice for the CKB, locked to the same H. */
export function createCkbInvoice(paymentHash: string, amount: bigint): Promise<InvoiceResult> {
  return maker.call<InvoiceResult>("new_invoice", {
    amount: toHex(amount),
    currency: TESTNET_CURRENCY,
    description: "Oppalix swap: CKB to the maker",
    payment_hash: paymentHash,
    hash_algorithm: "sha256",
    expiry: toHex(MAKER_INVOICE_EXPIRY_S),
    final_expiry_delta: toHex(MAKER_FINAL_EXPIRY_MS),
  });
}

/** Which swap step 6 is for. Everything else is read from the maker's node. */
export type PayoutSwap = { paymentHash: string; traderInvoice: string; traderPubkey: string };

/** Step 6's numbers, as millisecond timestamps (limitMs and outgoingDeltaMs are durations). */
export type PayoutPlan = {
  deadlineMs: bigint;
  limitMs: bigint;
  outgoingDeltaMs: bigint;
  incomingLockMs: bigint;
  /** Why the maker must not pay out; empty if it may. */
  problems: string[];
};

/**
 * Step 6, first half, once the trader's CKB is held: works out the maker's
 * deadline from the incoming lock and its own invoice (both read from its
 * node), and the cap on the outgoing lock: half the time left (timing.ts).
 */
export async function planPayout(swap: PayoutSwap): Promise<PayoutPlan> {
  const incoming = await findTlc(maker, swap.traderPubkey, "CKB", swap.paymentHash);
  if (!incoming) throw new Error("the maker doesn't hold the trader's CKB payment");
  const own = await getInvoice(maker, swap.paymentHash);
  const ownExpiry = own ? invoiceExpiresAtMs(own.invoice) : undefined;
  if (ownExpiry === undefined) throw new Error("the maker's own invoice is missing or has no expiry");
  const incomingLockMs = fromHex(incoming.expiry);
  const deadlineMs = makerDeadlineMs({ incomingTlcExpiryMs: incomingLockMs, makerInvoiceExpiresAtMs: ownExpiry });

  const outgoingDeltaMs = finalExpiryDeltaMs(await parseInvoice(maker, swap.traderInvoice));
  const { limitMs, problems } = outgoingLockLimit({
    makerDeadlineMs: deadlineMs,
    outgoingFinalExpiryDeltaMs: outgoingDeltaMs,
    nowMs: BigInt(Date.now()),
  });
  return { deadlineMs, limitMs, outgoingDeltaMs, incomingLockMs, problems };
}

/**
 * What step 6 saw after paying: the real outgoing lock and its check, or the
 * payment already finished before its TLC showed in the channel (P0-7). Then
 * there's no lock left to check: `Success` means the trader settled, so the
 * maker holds P; `Failed` means nothing was paid.
 */
export type PayoutSent =
  | { seen: "lock"; outgoingLockMs: bigint; problems: string[] }
  | { seen: "finished"; status: "Success" | "Failed"; problems: [] };

/**
 * Step 6, second half: pays the trader's invoice with the planned cap, then
 * reads the real outgoing lock from the channel and checks it ends in time.
 * The payment can't be taken back, so a failed check is returned, not thrown.
 */
export async function sendPayout(swap: PayoutSwap, plan: PayoutPlan): Promise<PayoutSent> {
  await maker.call("send_payment", {
    invoice: swap.traderInvoice,
    final_tlc_expiry_delta: toHex(plan.outgoingDeltaMs),
    tlc_expiry_limit: toHex(plan.limitMs),
  });
  const seen = await waitFor("the maker's cWBTC payment to show in its channel, or to finish", async () => {
    const tlc = await findTlc(maker, swap.traderPubkey, "cWBTC", swap.paymentHash);
    if (tlc) return { tlc };
    const status = (await getPayment(maker, swap.paymentHash))?.status;
    return status === "Success" || status === "Failed" ? { status } : undefined;
  });
  if (seen.tlc === undefined) return { seen: "finished", status: seen.status, problems: [] };
  const outgoingLockMs = fromHex(seen.tlc.expiry);
  const problems = checkExpiryOrder({
    makerDeadlineMs: plan.deadlineMs,
    outgoingTlcExpiryMs: outgoingLockMs,
    nowMs: BigInt(Date.now()),
  });
  return { seen: "lock", outgoingLockMs, problems };
}

/**
 * Step 8, once the maker's payment has succeeded: takes the secret P its node
 * learned from the trader, checks sha256(P) == H, and settles the CKB invoice.
 */
export async function settleWithLearnedSecret(paymentHash: string): Promise<void> {
  const learned = (await getPayment(maker, paymentHash))?.payment_preimage ?? "";
  assertNoProblems("maker's preimage check", checkPreimage(learned, paymentHash));
  await settleInvoice(maker, paymentHash, learned);
}
