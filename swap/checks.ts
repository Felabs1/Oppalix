// The safety checks of an Oppalix swap. They're plain functions with no network
// calls, so they're easy to test (see checks.test.ts).
//
// The rules follow the Fiber docs:
// - Hold invoices: https://www.fiber.world/docs/concept/payments/hold-invoice
// - The Cross-Chain Hub's "Expiry Cascade" and "Preimage Verification":
//   https://www.fiber.world/docs/res/cross-chain-htlc
//
// Each check returns a list of problems. An empty list means it passed.

import { createHash, randomBytes } from "node:crypto";
import { fromHex } from "./rpc.ts";

// ---------------------------------------------------------------- secrets

/** SHA-256 of a 0x-prefixed hex string, returned as 0x-prefixed hex. */
export function sha256Hex(hex: string): string {
  return `0x${createHash("sha256").update(Buffer.from(strip0x(hex), "hex")).digest("hex")}`;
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

// ---------------------------------------------------------------- scripts

/** A CKB script, as the RPC takes it in JSON. */
export type Script = { code_hash: string; hash_type: "type" | "data" | "data1" | "data2"; args: string };

/** Testnet cWBTC, from https://www.fiber.world/docs/quick-start/transfer-stablecoin */
export const CWBTC: Script = {
  code_hash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
  hash_type: "type",
  args: "0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000",
};

const HASH_TYPES = { data: 0, type: 1, data1: 2, data2: 4 } as const;

/**
 * Encodes a script the way parse_invoice reports an invoice's udt_script:
 * CKB's molecule "table" format. Layout, with all integers 4-byte little-endian:
 *   total size | offset of code_hash | offset of hash_type | offset of args
 *   | code_hash (32 bytes) | hash_type (1 byte) | args length | args
 */
export function encodeScript(script: Script): string {
  const codeHash = Buffer.from(strip0x(script.code_hash), "hex");
  const args = Buffer.from(strip0x(script.args), "hex");
  if (codeHash.length !== 32) throw new RangeError("code_hash must be 32 bytes");
  const header = 16; // the size field plus three offsets
  const total = header + 32 + 1 + 4 + args.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(total, 0);
  out.writeUInt32LE(header, 4);
  out.writeUInt32LE(header + 32, 8);
  out.writeUInt32LE(header + 33, 12);
  codeHash.copy(out, header);
  out.writeUInt8(HASH_TYPES[script.hash_type], header + 32);
  out.writeUInt32LE(args.length, header + 33);
  args.copy(out, header + 37);
  return `0x${out.toString("hex")}`;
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

  if (invoice.currency !== "Fibt") problems.push(`currency is ${invoice.currency}, not Fibt (Testnet)`);

  if (invoice.amount === undefined) problems.push("invoice has no amount");
  else if (fromHex(invoice.amount) !== want.amount)
    problems.push(`amount is ${fromHex(invoice.amount)}, expected ${want.amount}`);

  if (!sameHex(invoice.data.payment_hash, want.paymentHash)) problems.push("payment hash doesn't match the swap's hash");

  const algorithm = attr(invoice, "hash_algorithm");
  if (algorithm !== "sha256") problems.push(`hash algorithm is ${String(algorithm ?? "ckb_hash (the default)")}, not sha256`);

  const udt = attr(invoice, "udt_script");
  if (want.asset === null) {
    if (udt !== undefined) problems.push("invoice asks for a token, but this leg is CKB");
  } else if (typeof udt !== "string" || !sameHex(udt, encodeScript(want.asset))) {
    problems.push("invoice doesn't ask for the expected token");
  }

  const payee = attr(invoice, "payee_public_key");
  if (typeof payee !== "string" || !sameHex(payee, want.payee)) problems.push("invoice isn't payable to the expected node");

  const delta = finalExpiryDeltaMs(invoice);
  if (delta > want.maxFinalExpiryDeltaMs)
    problems.push(`final expiry ${minutes(delta)} is longer than the allowed ${minutes(want.maxFinalExpiryDeltaMs)}`);
  if (want.minFinalExpiryDeltaMs !== undefined && delta < want.minFinalExpiryDeltaMs)
    problems.push(`final expiry ${minutes(delta)} is shorter than the required ${minutes(want.minFinalExpiryDeltaMs)}`);

  const expiresAt = invoiceExpiresAtMs(invoice);
  if (expiresAt === undefined) {
    problems.push("invoice has no expiry time");
  } else if (expiresAt - want.nowMs < want.minRemainingMs) {
    problems.push(`invoice expires in ${minutes(expiresAt - want.nowMs)}, needs at least ${minutes(want.minRemainingMs)}`);
  }

  return problems;
}

/** When the invoice expires, in milliseconds since the epoch (undefined if it has no expiry). */
export function invoiceExpiresAtMs(invoice: Invoice): bigint | undefined {
  const seconds = attr(invoice, "expiry_time");
  return typeof seconds === "string" ? fromHex(invoice.data.timestamp) + fromHex(seconds) * 1000n : undefined;
}

// ---------------------------------------------------------------- timing
//
// How long a payment stays locked (its TLC expiry) isn't simply the invoice's
// final expiry. From Fiber v0.10.1's source (crates/fiber-lib/src/fiber/graph.rs,
// rand_tlc_expiry_delta), not the docs: the payer's node adds a random privacy
// padding of 1 to n times 4 hours, bounded by the payment's tlc_expiry_limit
// (default 14 days). With a limit under final expiry + 8 h, the padding is
// exactly 4 h. Our Testnet runs measured locks of 5 to 7 days with the default.

/** The smallest privacy padding Fiber adds to a payment's lock. */
export const PRIVACY_PADDING_MS = 4n * 60n * 60n * 1000n;

/**
 * The maker's deadline to settle its CKB invoice: the earlier of its invoice's
 * expiry and the incoming payment's lock. After that its node releases the held
 * payment back to the trader (v0.10.1 source: channel.rs, hold_expire_at).
 */
export function makerDeadlineMs(t: { incomingTlcExpiryMs: bigint; makerInvoiceExpiresAtMs: bigint }): bigint {
  return t.incomingTlcExpiryMs < t.makerInvoiceExpiresAtMs ? t.incomingTlcExpiryMs : t.makerInvoiceExpiresAtMs;
}

/**
 * Step 6, before the maker pays out (the docs' Cross-Chain Hub "Expiry
 * Cascade": cap the outgoing expiry at half the time left on the incoming side).
 * Returns the tlc_expiry_limit for the maker's payment. Otherwise the trader
 * could wait until the maker can no longer settle, then still settle the cWBTC.
 */
export function outgoingLockLimit(t: { makerDeadlineMs: bigint; outgoingFinalExpiryDeltaMs: bigint; nowMs: bigint }): {
  limitMs: bigint;
  problems: string[];
} {
  const remaining = t.makerDeadlineMs - t.nowMs;
  const limitMs = remaining / 2n;
  const needed = t.outgoingFinalExpiryDeltaMs + PRIVACY_PADDING_MS;
  const fifteenDays = 15n * 24n * 60n * 60n * 1000n;
  // The docs give the TLC expiry as a u64 without a unit. Our probes show
  // millisecond timestamps; refuse anything that doesn't look like one.
  if (remaining <= 0n) return { limitMs, problems: ["the maker's deadline has already passed"] };
  if (remaining > fifteenDays) return { limitMs, problems: [`deadline ${t.makerDeadlineMs} doesn't look like a millisecond timestamp`] };
  if (limitMs < needed)
    return { limitMs, problems: [`half the maker's remaining time is ${minutes(limitMs)}, but the outgoing payment needs ${minutes(needed)}`] };
  return { limitMs, problems: [] };
}

/**
 * Step 6, right after the maker pays: checks the real outgoing lock, read from
 * the channel. It must end within half the time the maker has left to settle.
 */
export function checkExpiryOrder(t: { makerDeadlineMs: bigint; outgoingTlcExpiryMs: bigint; nowMs: bigint }): string[] {
  const remaining = t.makerDeadlineMs - t.nowMs;
  const outgoing = t.outgoingTlcExpiryMs - t.nowMs;
  if (remaining <= 0n) return ["the maker's deadline has already passed"];
  if (2n * outgoing > remaining)
    return [`the outgoing payment is locked for ${minutes(outgoing)}, more than half of the maker's remaining ${minutes(remaining)}`];
  return [];
}

// ---------------------------------------------------------------- helpers

/** Throws with every problem listed, or does nothing if there are none. */
export function assertNoProblems(what: string, problems: string[]): void {
  if (problems.length > 0) throw new Error(`${what} failed:\n  - ${problems.join("\n  - ")}`);
}

function strip0x(hex: string): string {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

function sameHex(a: string, b: string): boolean {
  return strip0x(a).toLowerCase() === strip0x(b).toLowerCase();
}

function minutes(ms: bigint): string {
  return `${Number(ms) / 60_000} min`;
}
