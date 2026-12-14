// The words the swap modal shows (SwapDialog.tsx): its title, the swap's steps, what the trader got, and why
// a swap stopped. Kept apart from the component so tests can check them.

import { formatAmount } from "../../../swap/units/format.ts";
import { type Coin, legs, type Side } from "../../../swap/units/legs.ts";
import type { Quote, Step } from "../trade/trade-types.ts";
import type { SwapRun } from "../trade/use-swap.ts";

/** Each step of a swap, in order, as the trader reads it. */
export function stepLabels(side: Side): [Step, string][] {
  const { traderPays: pays, traderGets: gets } = legs(side);
  return [
    ["invoiced", `Your node made an invoice for the ${gets}`],
    ["started", `The maker accepted it and sent its invoice for the ${pays}`],
    ["paid", `Your node checked the maker's invoice and sent the ${pays}`],
    ["received", `The ${gets} arrived`],
    ["completed", `The maker collected the ${pays}`],
  ];
}

export function dialogTitle(run: SwapRun): string {
  if (run.ended === undefined) return run.quote.side === "buy" ? "Buying cWBTC" : "Selling cWBTC";
  return run.ended === "ok" ? "Swap complete" : "Swap stopped";
}

const amountOf = (coin: Coin, quote: Quote) => formatAmount(coin === "CKB" ? quote.ckb : quote.cwbtc);

/** "You got 0.00000312 cWBTC for 10 CKB." A finished swap moves exactly the quoted amounts. */
export function resultLine(quote: Quote): string {
  const { traderPays: pays, traderGets: gets } = legs(quote.side);
  return `You got ${amountOf(gets, quote)} ${gets} for ${amountOf(pays, quote)} ${pays}.`;
}

/** Why a swap stopped, then what happened to the trader's funds. */
export function stoppedLine(ended: { error: string; funds?: string }): string {
  const reason = ended.error.charAt(0).toUpperCase() + ended.error.slice(1);
  return ended.funds ? `${reason}. ${ended.funds}` : `${reason}.`;
}
