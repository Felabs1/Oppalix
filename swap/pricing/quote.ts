// How a swap is priced (D17): the trader pays CKB and receives cWBTC, priced as
// BTC from Binance's USDT prices, less the maker's spread. Plain functions with
// no network calls: price.ts fetches the prices, service.ts keeps the quotes.

import { UNIT } from "../units/asset.ts";
import { formatAmount } from "../units/format.ts";

/** USDT prices in 8-decimal units, like the assets (UNIT = 1 USDT). */
export type Prices = { btcUsdt: bigint; ckbUsdt: bigint };

// Settings approved for P0-6.
export const SPREAD_BPS = 100n; // the maker's margin: 100 basis points = 1%
export const QUOTE_TTL_MS = 30_000; // the trader must start the swap within this
export const MIN_SWAP_CKB = 1n * UNIT;
export const MAX_SWAP_CKB = 100n * UNIT;

export type Quote = {
  quoteId: string;
  traderPubkey: string;
  /** What the trader pays, in shannons: at most what it asked to spend. */
  ckbAmount: bigint;
  /** What the trader receives, in cWBTC base units. */
  cwbtcAmount: bigint;
  /** CKB per BTC before the spread, for people; the two amounts are what count. */
  ckbPerBtc: string;
  expiresAtMs: number;
};

/**
 * Prices a swap for a trader who wants to spend up to `maxCkb` shannons.
 * Both assets have 8 decimals, so units convert through their USDT prices
 * directly. One cWBTC unit is worth about 0.3 CKB at today's prices, so the
 * trader gets the whole cWBTC units its CKB can buy, and pays only the CKB
 * those units cost, rounded up to the next shannon. That way the rounding
 * costs the trader less than one shannon, not up to one cWBTC unit.
 */
export function priceSwap(
  prices: Prices,
  maxCkb: bigint,
): { ckbAmount: bigint; cwbtcAmount: bigint; problems: string[] } {
  const problems: string[] = [];
  if (maxCkb < MIN_SWAP_CKB || maxCkb > MAX_SWAP_CKB)
    problems.push(`the amount must be between ${formatAmount(MIN_SWAP_CKB)} and ${formatAmount(MAX_SWAP_CKB)} CKB`);

  const ckbSide = prices.ckbUsdt * (10_000n - SPREAD_BPS); // CKB's USDT price, less the spread
  const btcSide = prices.btcUsdt * 10_000n;
  const cwbtcAmount = (maxCkb * ckbSide) / btcSide; // rounded down to whole units
  const ckbAmount = (cwbtcAmount * btcSide + ckbSide - 1n) / ckbSide; // rounded up to whole shannons
  if (cwbtcAmount === 0n) problems.push("the amount is too small to buy any cWBTC");
  return { ckbAmount, cwbtcAmount, problems };
}

/** CKB per BTC before the spread, e.g. "30969412.79373368". */
export function ckbPerBtc(prices: Prices): string {
  return formatAmount((prices.btcUsdt * UNIT) / prices.ckbUsdt);
}

/** Why a quote can't start a swap, or undefined if it can. */
export function quoteProblem(
  quote: Quote | undefined,
  alreadyUsed: boolean,
  nowMs: number,
): "unknown" | "used" | "expired" | undefined {
  if (quote === undefined) return "unknown";
  if (alreadyUsed) return "used";
  if (nowMs >= quote.expiresAtMs) return "expired";
  return undefined;
}
