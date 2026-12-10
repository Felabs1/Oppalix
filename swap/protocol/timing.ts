// How long each payment of a swap stays locked, and the rules that keep the
// maker safe (the docs' Cross-Chain Hub "Expiry Cascade":
// https://www.fiber.world/docs/res/cross-chain-htlc). No network calls.
//
// How long a payment stays locked (its TLC expiry) isn't simply the invoice's
// final expiry. From Fiber v0.10.1's source (crates/fiber-lib/src/fiber/graph.rs,
// rand_tlc_expiry_delta), not the docs: the payer's node adds a random privacy
// padding of 1 to n times 4 hours, bounded by the payment's tlc_expiry_limit
// (default 14 days). With a limit under final expiry + 8 h, the padding is
// exactly 4 h. Our Testnet runs measured locks of 5 to 7 days with the default.

import { formatMinutes } from "../units/format.ts";

export const MINUTE = 60_000n;
export const HOUR = 60n * MINUTE;

/** The smallest privacy padding Fiber adds to a payment's lock. */
export const PRIVACY_PADDING_MS = 4n * HOUR;

/**
 * How long before a held payment's lock ends the receiving node gives it back.
 * From Fiber v0.10.1's source, not the docs (channel.rs,
 * maintain_expiring_received_tlcs): the node fails a received TLC once
 * lock < now + tlc_expiry_delay + CHECK_CHANNELS_INTERVAL. tlc_expiry_delay is
 * 2/3 of one 4-hour epoch, 160 min; the check runs every 60 s; so 161 min.
 * We round up to 3 h for slack.
 */
export const HOLD_RELEASE_MARGIN_MS = 3n * HOUR;

// ------------------------------------------------------------ our settings (D13)

// The trader's cWBTC invoice: the docs' minimum final expiry, 160 min.
// The maker's payment to it is locked 160 min + 4 h = 6 h 40 min.
export const TRADER_FINAL_EXPIRY_MS = 160n * MINUTE;
export const TRADER_INVOICE_EXPIRY_S = 60n * 60n; // the trader settles within 1 h or not at all
// The maker's CKB invoice: 13 h. The trader's payment to it is locked 13 h + 4 h = 17 h.
// The maker's node gives a held payment back 3 h before its lock ends
// (HOLD_RELEASE_MARGIN_MS), so the maker has 14 h to settle. Half of that (7 h)
// covers its 6 h 40 min payment with 20 min to spare (the docs' Cross-Chain Hub rule).
// The invoice expiry is 17 h too: the docs say a hold also ends when the
// invoice expires (v0.10.1 doesn't do that; see makerDeadlineMs below).
export const MAKER_FINAL_EXPIRY_MS = 13n * HOUR;
export const MAKER_INVOICE_EXPIRY_S = 17n * 60n * 60n;
// The trader caps its own CKB lock: 13 h + 4 h padding + 10 min slack.
export const TRADER_TLC_EXPIRY_LIMIT_MS = MAKER_FINAL_EXPIRY_MS + PRIVACY_PADDING_MS + 10n * MINUTE;
// The longest final expiry the maker accepts from the trader: its outgoing lock
// (final + padding) must fit in half of its own 14 h. That's 180 min.
export const MAKER_MAX_TRADER_FINAL_MS =
  (MAKER_FINAL_EXPIRY_MS + PRIVACY_PADDING_MS - HOLD_RELEASE_MARGIN_MS) / 2n - PRIVACY_PADDING_MS;

// ------------------------------------------------------------ rules

/**
 * The maker's deadline to settle its CKB invoice: the earlier of
 * - the incoming payment's lock minus HOLD_RELEASE_MARGIN_MS (the source:
 *   that's when the maker's own node gives the held payment back), and
 * - its invoice's expiry (the docs' Hold Invoice page says the hold also ends
 *   there; our P0-4 probe showed v0.10.1 doesn't, but we keep the stricter rule).
 */
export function makerDeadlineMs(t: { incomingTlcExpiryMs: bigint; makerInvoiceExpiresAtMs: bigint }): bigint {
  const releasedAt = t.incomingTlcExpiryMs - HOLD_RELEASE_MARGIN_MS;
  return releasedAt < t.makerInvoiceExpiresAtMs ? releasedAt : t.makerInvoiceExpiresAtMs;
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
  const fifteenDays = 15n * 24n * HOUR;
  // The docs give the TLC expiry as a u64 without a unit. Our probes show
  // millisecond timestamps; refuse anything that doesn't look like one.
  if (remaining <= 0n) return { limitMs, problems: ["the maker's deadline has already passed"] };
  if (remaining > fifteenDays)
    return { limitMs, problems: [`deadline ${t.makerDeadlineMs} doesn't look like a millisecond timestamp`] };
  if (limitMs < needed)
    return {
      limitMs,
      problems: [
        `half the maker's remaining time is ${formatMinutes(limitMs)}, but the outgoing payment needs ${formatMinutes(needed)}`,
      ],
    };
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
    return [
      `the outgoing payment is locked for ${formatMinutes(outgoing)}, more than half of the maker's remaining ${formatMinutes(remaining)}`,
    ];
  return [];
}
