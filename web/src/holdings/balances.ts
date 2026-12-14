// What you hold, in the two groups your profile page shows (profile/, D34): what's in your channels, which
// you trade with, and what's in your JoyID wallet. Worth is in dollars at Binance's prices (D17). The
// wallet's cWBTC sits in cells that also hold CKB, which isn't plain CKB, so that CKB has its own line
// (D30). So does the CKB in the wallet's other cells, DOBs and other tokens, so the CKB lines add up to
// what JoyID shows (D31). Your node's own CKB, kept for its channel reserve, isn't counted: it isn't yours
// to spend.
import type { Channel } from "@nervosnetwork/fiber-js";
import type { Coin } from "../../../swap/units/legs.ts";
import { amountNumber } from "../format.ts";
import type { Live } from "../market/use-market.ts";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import { otherCellsCkb } from "./wallet-capacity.ts";

/** One line: an amount of a coin, and where it sits when the group's title doesn't say it all. */
export type Holding = { coin: Coin; units: bigint; where?: string };
type Wallet = Omit<Extract<WalletAccount, { status: "read" }>, "status" | "address">;

export function channelHoldings(channels: { ckb?: Channel; cwbtc?: Channel }): Holding[] {
  return [
    { coin: "cWBTC", units: BigInt(channels.cwbtc?.local_balance ?? 0) },
    { coin: "CKB", units: BigInt(channels.ckb?.local_balance ?? 0) },
  ];
}

export function walletHoldings(wallet: Wallet): Holding[] {
  return [
    { coin: "cWBTC", units: wallet.cwbtc.units },
    { coin: "CKB", units: wallet.balance },
    { coin: "CKB", units: wallet.cwbtc.ckb, where: "held with your cWBTC" },
    {
      coin: "CKB",
      units: otherCellsCkb(wallet.capacity, wallet.balance, wallet.cwbtc.ckb),
      where: "held in your DOBs and other cells",
    },
  ];
}

export const worth = (holding: Holding, prices: Live): number =>
  amountNumber(holding.units) * (holding.coin === "cWBTC" ? prices.btcUsd : prices.ckbUsd);

export const totalWorth = (holdings: Holding[], prices: Live): number =>
  holdings.reduce((sum, holding) => sum + worth(holding, prices), 0);
