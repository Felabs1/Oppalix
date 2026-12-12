// Which coin each leg of a swap moves, for a buy or a sell (D28). The trader always pays
// into the maker's hold invoice and receives through its own invoice:
// - buy: the trader pays CKB and receives cWBTC;
// - sell: the trader pays cWBTC and receives CKB.
// Plain functions, so the maker's service and the browser app share them.

import { CWBTC, type Script } from "./asset.ts";

export type Side = "buy" | "sell";
export type Coin = "CKB" | "cWBTC";

export type Legs = {
  /** What the trader pays into the maker's hold invoice. */
  traderPays: Coin;
  /** What the maker pays into the trader's invoice. */
  traderGets: Coin;
};

export function legs(side: Side): Legs {
  return side === "buy" ? { traderPays: "CKB", traderGets: "cWBTC" } : { traderPays: "cWBTC", traderGets: "CKB" };
}

export function isSide(value: unknown): value is Side {
  return value === "buy" || value === "sell";
}

/** The token script an invoice for this coin carries, or null for CKB. */
export function coinScript(coin: Coin): Script | null {
  return coin === "CKB" ? null : CWBTC;
}

/** The amount of this coin in a swap, from its two amounts. */
export function amountOf(coin: Coin, amounts: { ckbAmount: bigint; cwbtcAmount: bigint }): bigint {
  return coin === "CKB" ? amounts.ckbAmount : amounts.cwbtcAmount;
}
