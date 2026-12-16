// The trader's side of a swap: steps 2, 5 and 7 of docs/ARCHITECTURE.md, "Swap flow",
// for a buy or a sell (legs.ts). Each function does one step on the trader's node
// and returns what it learned; the caller prints it. Step 1 is newSecret() in secret.ts.
//
// The browser app will run these steps through fiber-js instead of this RPC
// client. What carries over as is: the checks (checks.ts) and settings (timing.ts).
// One difference (D3): the browser makes an ordinary invoice with P in step 2, so
// its node settles by itself. This script keeps the hold invoice, so tests can
// play a trader who delays or never settles.

import { type InvoiceResult, parseInvoice, settleInvoice, trader } from "../fiber/fiber.ts";
import { TESTNET_CURRENCY } from "../units/asset.ts";
import { toHex } from "../units/hex.ts";
import { coinScript, legs, type Side } from "../units/legs.ts";
import { assertNoProblems, checkInvoice } from "./checks.ts";
import {
  MAKER_FINAL_EXPIRY_MS,
  MINUTE,
  PRIVACY_PADDING_MS,
  TRADER_FINAL_EXPIRY_MS,
  TRADER_INVOICE_EXPIRY_S,
  TRADER_TLC_EXPIRY_LIMIT_MS,
} from "./timing.ts";

/**
 * Step 2: a hold invoice for what the trader receives (cWBTC for a buy, CKB for a
 * sell), locked to H. It has no preimage, so only the trader can settle it.
 */
export function createTraderInvoice(paymentHash: string, side: Side, amount: bigint): Promise<InvoiceResult> {
  const coin = legs(side).traderGets;
  const script = coinScript(coin);
  return trader.call<InvoiceResult>("new_invoice", {
    amount: toHex(amount),
    currency: TESTNET_CURRENCY,
    description: `Oppalix swap: ${coin} to the trader`,
    ...(script === null ? {} : { udt_type_script: script }),
    payment_hash: paymentHash,
    hash_algorithm: "sha256",
    expiry: toHex(TRADER_INVOICE_EXPIRY_S),
    final_expiry_delta: toHex(TRADER_FINAL_EXPIRY_MS),
  });
}

/**
 * Step 5: checks the maker's invoice is exactly what was agreed (CKB for a buy,
 * cWBTC for a sell), then pays it.
 * An invoice's final expiry is only a minimum: by default the payer's node adds
 * a random padding of up to 14 days in total (our first runs measured 5 to 7
 * days), so the payment caps its lock with tlc_expiry_limit (send_payment in
 * https://www.fiber.world/docs/api-reference/payments/payment).
 */
export async function checkAndPayMakerInvoice(
  address: string,
  agreed: { side: Side; amount: bigint; paymentHash: string; makerPubkey: string },
): Promise<void> {
  const seen = await parseInvoice(trader, address);
  assertNoProblems(
    "trader's check of the maker's invoice",
    checkInvoice(seen, {
      amount: agreed.amount,
      asset: coinScript(legs(agreed.side).traderPays),
      paymentHash: agreed.paymentHash,
      payee: agreed.makerPubkey,
      // The trader's lock is this final expiry plus the 4 h padding, capped by its tlc_expiry_limit.
      maxFinalExpiryDeltaMs: TRADER_TLC_EXPIRY_LIMIT_MS - PRIVACY_PADDING_MS,
      minRemainingMs: 30n * MINUTE,
      nowMs: BigInt(Date.now()),
    }),
  );
  await trader.call("send_payment", {
    invoice: address,
    final_tlc_expiry_delta: toHex(MAKER_FINAL_EXPIRY_MS),
    tlc_expiry_limit: toHex(TRADER_TLC_EXPIRY_LIMIT_MS),
  });
}

/** Step 7: settles the trader's own invoice with P. This reveals P to the maker through its payment. */
export function settleTraderInvoice(paymentHash: string, preimage: string): Promise<void> {
  return settleInvoice(trader, paymentHash, preimage);
}
