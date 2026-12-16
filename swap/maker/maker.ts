// The maker's invoices in a swap: steps 3, 4 and 8 of docs/ARCHITECTURE.md, "Swap flow".
// Step 6, paying out, is in payout.ts. Each function does one step on the maker's
// node and returns what it learned; the caller prints it. run-swap.ts and the swap
// service call these.

import { getPayment, type InvoiceResult, maker, parseInvoice, settleInvoice } from "../fiber/fiber.ts";
import { assertNoProblems, checkInvoice, type Invoice } from "../protocol/checks.ts";
import { checkPreimage } from "../protocol/secret.ts";
import {
  MAKER_FINAL_EXPIRY_MS,
  MAKER_INVOICE_EXPIRY_S,
  MAKER_MAX_TRADER_FINAL_MS,
  MINUTE,
} from "../protocol/timing.ts";
import { TESTNET_CURRENCY } from "../units/asset.ts";
import { toHex } from "../units/hex.ts";
import { coinScript, legs, type Side } from "../units/legs.ts";

/**
 * Step 3: checks the trader's invoice is exactly what was agreed: cWBTC for a
 * buy, CKB for a sell (legs.ts). Returns it as parsed.
 */
export async function checkTraderInvoice(
  address: string,
  agreed: { side: Side; amount: bigint; paymentHash: string; traderPubkey: string },
): Promise<Invoice> {
  const seen = await parseInvoice(maker, address);
  assertNoProblems(
    "maker's check of the trader's invoice",
    checkInvoice(seen, {
      amount: agreed.amount,
      asset: coinScript(legs(agreed.side).traderGets),
      paymentHash: agreed.paymentHash,
      payee: agreed.traderPubkey,
      maxFinalExpiryDeltaMs: MAKER_MAX_TRADER_FINAL_MS,
      minRemainingMs: 30n * MINUTE,
      nowMs: BigInt(Date.now()),
    }),
  );
  return seen;
}

/**
 * Step 4: a hold invoice for what the trader pays, locked to the same H: CKB for
 * a buy, cWBTC for a sell. A token invoice carries the token's script, and its
 * amount is in the token's base units (the docs: Invoice, "User Defined Tokens").
 */
export function createMakerInvoice(paymentHash: string, side: Side, amount: bigint): Promise<InvoiceResult> {
  const coin = legs(side).traderPays;
  const script = coinScript(coin);
  return maker.call<InvoiceResult>("new_invoice", {
    amount: toHex(amount),
    currency: TESTNET_CURRENCY,
    description: `Oppalix swap: ${coin} to the maker`,
    ...(script === null ? {} : { udt_type_script: script }),
    payment_hash: paymentHash,
    hash_algorithm: "sha256",
    expiry: toHex(MAKER_INVOICE_EXPIRY_S),
    final_expiry_delta: toHex(MAKER_FINAL_EXPIRY_MS),
  });
}

/**
 * Step 8, once the maker's payment has succeeded: takes the secret P its node
 * learned from the trader, checks sha256(P) == H, and settles its own invoice.
 */
export async function settleWithLearnedSecret(paymentHash: string): Promise<void> {
  const learned = (await getPayment(maker, paymentHash))?.payment_preimage ?? "";
  assertNoProblems("maker's preimage check", checkPreimage(learned, paymentHash));
  await settleInvoice(maker, paymentHash, learned);
}
