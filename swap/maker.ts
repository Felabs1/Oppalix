// The maker's side of a swap: steps 3, 4, 6 and 8 of ARCHITECTURE.md, "Swap flow".
// Each function does one step on the maker's node and returns what it learned;
// the caller prints it. The swap service (P0-6) and recover.ts call these.

import { CWBTC, TESTNET_CURRENCY } from "./asset.ts";
import { findTlc } from "./channels.ts";
import {
  assertNoProblems,
  checkInvoice,
  checkPreimage,
  finalExpiryDeltaMs,
  type Invoice,
  invoiceExpiresAtMs,
} from "./checks.ts";
import { getPayment, type InvoiceResult, maker, settleInvoice, waitFor } from "./fiber.ts";
import { fromHex, toHex } from "./hex.ts";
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
  const seen = (await maker.call<{ invoice: Invoice }>("parse_invoice", { invoice: address })).invoice;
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

/** What step 6 worked out, as millisecond timestamps (limitMs is a duration). */
export type PayOutResult = { deadlineMs: bigint; limitMs: bigint; incomingLockMs: bigint; outgoingLockMs: bigint };

/**
 * Step 6, once the trader's CKB is held: works out the maker's deadline, pays
 * the trader's invoice with its lock capped at half the time left (timing.ts),
 * then reads the real lock from the channel and checks it.
 */
export async function payCwbtcInvoice(swap: {
  traderInvoice: string;
  seenTraderInvoice: Invoice;
  makerInvoice: Invoice;
  paymentHash: string;
  traderPubkey: string;
}): Promise<PayOutResult> {
  const incoming = await findTlc(maker, swap.traderPubkey, "CKB", swap.paymentHash);
  if (!incoming) throw new Error("the maker doesn't hold the trader's CKB payment");
  const makerInvoiceExpiry = invoiceExpiresAtMs(swap.makerInvoice);
  if (makerInvoiceExpiry === undefined) throw new Error("the maker's own invoice has no expiry");
  const incomingLockMs = fromHex(incoming.expiry);
  const deadlineMs = makerDeadlineMs({
    incomingTlcExpiryMs: incomingLockMs,
    makerInvoiceExpiresAtMs: makerInvoiceExpiry,
  });

  const outgoingDelta = finalExpiryDeltaMs(swap.seenTraderInvoice);
  const { limitMs, problems } = outgoingLockLimit({
    makerDeadlineMs: deadlineMs,
    outgoingFinalExpiryDeltaMs: outgoingDelta,
    nowMs: BigInt(Date.now()),
  });
  assertNoProblems("maker's time check", problems);

  await maker.call("send_payment", {
    invoice: swap.traderInvoice,
    final_tlc_expiry_delta: toHex(outgoingDelta),
    tlc_expiry_limit: toHex(limitMs),
  });
  const outgoing = await waitFor("the maker's cWBTC payment to appear in its channel", () =>
    findTlc(maker, swap.traderPubkey, "cWBTC", swap.paymentHash),
  );
  const outgoingLockMs = fromHex(outgoing.expiry);
  assertNoProblems(
    "maker's check of the real lock",
    checkExpiryOrder({ makerDeadlineMs: deadlineMs, outgoingTlcExpiryMs: outgoingLockMs, nowMs: BigInt(Date.now()) }),
  );
  return { deadlineMs, limitMs, incomingLockMs, outgoingLockMs };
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
