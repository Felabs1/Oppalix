// What the maker does with a swap after a crash or restart (P0-4).
// Plain functions with no network calls, like checks.ts; recover.ts reads the
// maker's node, asks recoveryAction, and acts on the answer.

/** Invoice statuses, from the docs' API reference (Type CkbInvoiceStatus). */
export type InvoiceStatus = "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
/** Payment statuses, from the docs' API reference (Type PaymentStatus). */
export type PaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

/**
 * Which way a TLC from list_channels still holds funds: "out" (we offered it),
 * "in" (we received it), or null once its removal is confirmed. The docs (Type
 * TlcStatus) give the status as { Outbound: ... } or { Inbound: ... }; for
 * RemoveAckConfirmed they say "it's safe to remove this tlc". In P0-4 such
 * entries stayed in pending_tlcs after the payment had already failed back.
 */
export function heldTlcDirection(status: unknown): "out" | "in" | null {
  if (typeof status === "object" && status !== null) {
    const s = status as Record<string, unknown>;
    if (typeof s.Outbound === "string") return s.Outbound === "RemoveAckConfirmed" ? null : "out";
    if (typeof s.Inbound === "string") return s.Inbound === "RemoveAckConfirmed" ? null : "in";
  }
  throw new Error(`unexpected TLC status: ${JSON.stringify(status)}`);
}

/**
 * What the maker should do with a swap after a crash or restart. Modelled on
 * the Cross-Chain Hub's order states (https://www.fiber.world/docs/res/cross-chain-htlc):
 * - "settle": its cWBTC payment succeeded, so the trader revealed P; claim the CKB.
 * - "cancel": it never paid out, or its payment failed; give the CKB back.
 *   A Failed payment has "no unresolved issued TLC" (docs: Payment Lifecycle),
 *   and we also require that no cWBTC TLC with this hash is left in a channel.
 * - "wait": its payment is still in flight; the trader may still settle.
 * - "done": nothing left to do.
 * - "alert": a state our swap order should never produce; a person must look.
 */
export type RecoveryAction = "settle" | "cancel" | "wait" | "done" | "alert";

export function recoveryAction(s: {
  makerInvoice: InvoiceStatus;
  /** null: the maker has no payment with this hash (it never paid out). */
  makerPayment: PaymentStatus | null;
  /** A cWBTC TLC with this hash is still in one of the maker's channels. */
  outgoingTlcPending: boolean;
}): { action: RecoveryAction; reason: string } {
  const { makerInvoice: inv, makerPayment: pay, outgoingTlcPending: pending } = s;

  if (inv === "Paid") {
    return pay === "Success"
      ? { action: "done", reason: "the maker already settled its invoice" }
      : { action: "alert", reason: `the maker's invoice is Paid but its payment is ${pay ?? "missing"}` };
  }
  if (inv === "Cancelled" || inv === "Expired") {
    if (pay === "Success")
      return { action: "alert", reason: `the maker paid out but its invoice is ${inv}: the maker lost this swap` };
    if (pay === "Created" || pay === "Inflight" || pending)
      return { action: "alert", reason: `the maker's invoice is ${inv} but its payment is still in flight` };
    return { action: "done", reason: `the maker's invoice is ${inv} and nothing is held` };
  }
  if (inv === "Open") {
    if (pay !== null || pending) return { action: "alert", reason: "the maker paid out before the trader paid in" };
    return { action: "cancel", reason: "the trader hasn't paid; close the invoice so it can't be paid later" };
  }
  // inv === "Received": the trader's payment is held by the maker's node.
  if (pay === "Success") return { action: "settle", reason: "the maker's payment succeeded, so it knows P" };
  if (pay === "Created" || pay === "Inflight") return { action: "wait", reason: `the maker's payment is ${pay}` };
  if (pending) return { action: "wait", reason: "a cWBTC TLC with this hash is still in a channel" };
  return pay === "Failed"
    ? { action: "cancel", reason: "the maker's payment failed, so the trader can't get the cWBTC" }
    : { action: "cancel", reason: "the maker never paid out" };
}
