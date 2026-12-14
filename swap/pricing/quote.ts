// How a swap is priced (D17, D28): cWBTC is priced as BTC from Binance's USDT
// prices, and the maker's spread always goes against the trader: a buy gets less
// cWBTC, a sell gets less CKB. Plain functions with no network calls: price.ts
// fetches the prices, service.ts keeps the quotes.

import { UNIT } from "../units/asset.ts";
import { formatAmount } from "../units/format.ts";
import type { Side } from "../units/legs.ts";

/** USDT prices in 8-decimal units, like the assets (UNIT = 1 USDT). */
export type Prices = { btcUsdt: bigint; ckbUsdt: bigint };

// Settings approved for P0-6.
export const SPREAD_BPS = 100n; // the maker's margin: 100 basis points = 1%
export const QUOTE_TTL_MS = 30_000; // the trader must start the swap within this
export const MIN_SWAP_CKB = 1n * UNIT;
export const MAX_SWAP_CKB = 10_000n * UNIT; // raised from 100 CKB by Felix, 2026-12-14 (P1-7)

export type Quote = {
  quoteId: string;
  traderPubkey: string;
  /** buy: the trader pays the CKB and receives the cWBTC. sell: the other way round. */
  side: Side;
  /** In shannons. A buy pays at most what the trader asked to spend. */
  ckbAmount: bigint;
  /** In cWBTC base units. A sell pays exactly what the trader asked to sell. */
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
export function priceBuy(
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

/**
 * Prices a sale of exactly `cwbtcAmount` cWBTC units. The trader receives the
 * CKB they're worth less the spread, rounded down to the shannon, so the
 * rounding costs the trader less than one shannon. The CKB must be within the
 * same MIN_SWAP_CKB to MAX_SWAP_CKB limits as a buy.
 */
export function priceSell(
  prices: Prices,
  cwbtcAmount: bigint,
): { ckbAmount: bigint; cwbtcAmount: bigint; problems: string[] } {
  const ckbAmount = (cwbtcAmount * prices.btcUsdt * (10_000n - SPREAD_BPS)) / (prices.ckbUsdt * 10_000n);
  const problems: string[] = [];
  if (cwbtcAmount < 1n) problems.push("sell at least one cWBTC unit (0.00000001 cWBTC)");
  else if (ckbAmount < MIN_SWAP_CKB || ckbAmount > MAX_SWAP_CKB)
    problems.push(
      `the cWBTC must be worth between ${formatAmount(MIN_SWAP_CKB)} and ${formatAmount(MAX_SWAP_CKB)} CKB`,
    );
  return { ckbAmount, cwbtcAmount, problems };
}

/** What a trader asks to have priced: up to `maxCkb` shannons to spend on a buy, or cWBTC units to sell. */
export type QuoteAsk = { side: "buy"; maxCkb: bigint } | { side: "sell"; cwbtcAmount: bigint };

export function priceAsk(prices: Prices, ask: QuoteAsk): ReturnType<typeof priceBuy> {
  return ask.side === "buy" ? priceBuy(prices, ask.maxCkb) : priceSell(prices, ask.cwbtcAmount);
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
