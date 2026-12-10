// What each side checks before it acts: the other side's invoice (swap steps 3
// and 5) and the secret the maker learns (step 8). Plain functions with no
// network calls, so they're easy to test (see checks.test.ts).
//
// The rules follow the Fiber docs:
// - Hold invoices: https://www.fiber.world/docs/concept/payments/hold-invoice
// - The Cross-Chain Hub's "Preimage Verification":
//   https://www.fiber.world/docs/res/cross-chain-htlc
//
// Each check returns a list of problems. An empty list means it passed.

import { createHash, randomBytes } from "node:crypto";
import { encodeScript, type Script, TESTNET_CURRENCY } from "../units/asset.ts";
import { formatMinutes } from "../units/format.ts";
import { fromHex, sameHex, strip0x } from "../units/hex.ts";

// ---------------------------------------------------------------- secrets

/** SHA-256 of a 0x-prefixed hex string, returned as 0x-prefixed hex. */
export function sha256Hex(hex: string): string {
  return `0x${createHash("sha256")
    .update(Buffer.from(strip0x(hex), "hex"))
    .digest("hex")}`;
}

/** A fresh 32-byte secret P and its hash H = sha256(P). */
export function newSecret(): { preimage: string; paymentHash: string } {
  const preimage = `0x${randomBytes(32).toString("hex")}`;
  return { preimage, paymentHash: sha256Hex(preimage) };
}

/** Step 8: the secret we learned must really unlock our hash (the docs' "Preimage Verification"). */
export function checkPreimage(preimage: string | null | undefined, paymentHash: string): string[] {
  if (!preimage) return ["the payment succeeded but returned no preimage"];
  if (!/^0x[0-9a-fA-F]{64}$/.test(preimage)) return [`preimage isn't 32 bytes of hex: ${preimage}`];
  if (!sameHex(sha256Hex(preimage), paymentHash)) return ["sha256(preimage) doesn't match the payment hash"];
  return [];
}

// ---------------------------------------------------------------- invoices

/** The invoice object that parse_invoice and get_invoice return. */
export type Invoice = {
  currency: string;
  amount?: string;
  data: { timestamp: string; payment_hash: string; attrs: Record<string, unknown>[] };
};

/** The docs: v0.10.1 treats an invoice without a final expiry as 24 hours. */
export const MISSING_FINAL_EXPIRY_MS = 24n * 60n * 60n * 1000n;

/** What the checking side expects the invoice to say. */
export type InvoiceExpectations = {
  amount: bigint;
  /** null means CKB (no UDT script); otherwise the token's type script. */
  asset: Script | null;
  paymentHash: string;
  /** The node we're about to pay. */
  payee: string;
  /** Bounds on the final TLC expiry delta, in milliseconds. */
  maxFinalExpiryDeltaMs: bigint;
  minFinalExpiryDeltaMs?: bigint;
  /** The invoice must stay valid at least this long from now. */
  minRemainingMs: bigint;
  nowMs: bigint;
};

/** Reads one attribute from the invoice's attrs list, e.g. "hash_algorithm". */
export function attr(invoice: Invoice, key: string): unknown {
  for (const a of invoice.data.attrs) if (key in a) return a[key];
  return undefined;
}

/** The invoice's final TLC expiry delta in milliseconds (24 h if missing, as the node treats it). */
export function finalExpiryDeltaMs(invoice: Invoice): bigint {
  const v = attr(invoice, "final_htlc_minimum_expiry_delta");
  return typeof v === "string" ? fromHex(v) : MISSING_FINAL_EXPIRY_MS;
}

/**
 * Steps 3 and 5: before paying an invoice, check that it's exactly the
 * invoice we agreed on. Paying a wrong one could lose funds:
 * - a different hash algorithm or hash: our secret wouldn't unlock the other side;
 * - a different asset or amount: we'd pay the wrong thing;
 * - a long final expiry: the payee could hold our payment past our own deadline.
 */
export function checkInvoice(invoice: Invoice, want: InvoiceExpectations): string[] {
  const problems: string[] = [];

  if (invoice.currency !== TESTNET_CURRENCY)
    problems.push(`currency is ${invoice.currency}, not ${TESTNET_CURRENCY} (Testnet)`);

  if (invoice.amount === undefined) problems.push("invoice has no amount");
  else if (fromHex(invoice.amount) !== want.amount)
    problems.push(`amount is ${fromHex(invoice.amount)}, expected ${want.amount}`);

  if (!sameHex(invoice.data.payment_hash, want.paymentHash))
    problems.push("payment hash doesn't match the swap's hash");

  const algorithm = attr(invoice, "hash_algorithm");
  if (algorithm !== "sha256")
    problems.push(`hash algorithm is ${String(algorithm ?? "ckb_hash (the default)")}, not sha256`);

  const udt = attr(invoice, "udt_script");
  if (want.asset === null) {
    if (udt !== undefined) problems.push("invoice asks for a token, but this leg is CKB");
  } else if (typeof udt !== "string" || !sameHex(udt, encodeScript(want.asset))) {
    problems.push("invoice doesn't ask for the expected token");
  }

  const payee = attr(invoice, "payee_public_key");
  if (typeof payee !== "string" || !sameHex(payee, want.payee))
    problems.push("invoice isn't payable to the expected node");

  const delta = finalExpiryDeltaMs(invoice);
  if (delta > want.maxFinalExpiryDeltaMs)
    problems.push(
      `final expiry ${formatMinutes(delta)} is longer than the allowed ${formatMinutes(want.maxFinalExpiryDeltaMs)}`,
    );
  if (want.minFinalExpiryDeltaMs !== undefined && delta < want.minFinalExpiryDeltaMs)
    problems.push(
      `final expiry ${formatMinutes(delta)} is shorter than the required ${formatMinutes(want.minFinalExpiryDeltaMs)}`,
    );

  const expiresAt = invoiceExpiresAtMs(invoice);
  if (expiresAt === undefined) {
    problems.push("invoice has no expiry time");
  } else if (expiresAt - want.nowMs < want.minRemainingMs) {
    problems.push(
      `invoice expires in ${formatMinutes(expiresAt - want.nowMs)}, needs at least ${formatMinutes(want.minRemainingMs)}`,
    );
  }

  return problems;
}

/** When the invoice expires, in milliseconds since the epoch (undefined if it has no expiry). */
export function invoiceExpiresAtMs(invoice: Invoice): bigint | undefined {
  const seconds = attr(invoice, "expiry_time");
  return typeof seconds === "string" ? fromHex(invoice.data.timestamp) + fromHex(seconds) * 1000n : undefined;
}

// ---------------------------------------------------------------- helpers

/** Throws with every problem listed, or does nothing if there are none. */
export function assertNoProblems(what: string, problems: string[]): void {
  if (problems.length > 0) throw new Error(`${what} failed:\n  - ${problems.join("\n  - ")}`);
}
