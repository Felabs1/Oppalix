// Step 6 of a swap, the maker paying out (docs/ARCHITECTURE.md, "Swap flow"): once the
// trader's payment is held, plan the time limits, pay the trader's invoice, and
// check the lock the payment really got. cWBTC for a buy, CKB for a sell (legs.ts).
// The swap service and run-swap.ts call these.

import { findTlc } from "../fiber/channels.ts";
import { getInvoice, getPayment, maker, parseInvoice, waitFor } from "../fiber/fiber.ts";
import { finalExpiryDeltaMs, invoiceExpiresAtMs } from "../protocol/checks.ts";
import { checkExpiryOrder, makerDeadlineMs, outgoingLockLimit } from "../protocol/timing.ts";
import { fromHex, toHex } from "../units/hex.ts";
import { legs, type Side } from "../units/legs.ts";

/** Which swap step 6 is for. Everything else is read from the maker's node. */
export type PayoutSwap = { paymentHash: string; traderInvoice: string; traderPubkey: string; side: Side };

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
 * Step 6, first half, once the trader's payment is held: works out the maker's
 * deadline from the incoming lock and its own invoice (both read from its
 * node), and the cap on the outgoing lock: half the time left (timing.ts).
 */
export async function planPayout(swap: PayoutSwap): Promise<PayoutPlan> {
  const paid = legs(swap.side).traderPays;
  const incoming = await findTlc(maker, swap.traderPubkey, paid, swap.paymentHash);
  if (!incoming) throw new Error(`the maker doesn't hold the trader's ${paid} payment`);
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
  const coin = legs(swap.side).traderGets;
  const seen = await waitFor(`the maker's ${coin} payment to show in its channel, or to finish`, async () => {
    const tlc = await findTlc(maker, swap.traderPubkey, coin, swap.paymentHash);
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
