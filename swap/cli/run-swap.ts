// P0-3: one complete swap between our two local Testnet nodes.
// The trader sells CKB and buys cWBTC, using two hold invoices locked to the
// same SHA-256 payment hash. See docs/ARCHITECTURE.md, "Swap flow".
//
// Usage: npm run swap
// Needs both nodes running and connected, and the two channels from README step 6.
//
// P0-4 test hook: STOP_AFTER=4|5|6|7 npm run swap exits right after that step,
// with no cleanup, as if the process crashed. Then see swap/cli/recover.ts.
//
// This script plays both roles because both nodes are on this machine: it calls
// the trader's steps (trader.ts) and the maker's (maker.ts) in order and prints them.

import { type Channel, findTlc, readyChannelPair } from "../fiber/channels.ts";
import { cancelInvoice, maker, nodePubkey, trader, waitForPaymentSuccess, waitForReceived } from "../fiber/fiber.ts";
import type { FiberNode } from "../fiber/rpc.ts";
import { checkTraderInvoice, createMakerInvoice, settleWithLearnedSecret } from "../maker/maker.ts";
import { planPayout, sendPayout } from "../maker/payout.ts";
import { assertNoProblems } from "../protocol/checks.ts";
import { newSecret } from "../protocol/secret.ts";
import { MAKER_MAX_TRADER_FINAL_MS, MINUTE } from "../protocol/timing.ts";
import { checkAndPayMakerInvoice, createTraderInvoice, settleTraderInvoice } from "../protocol/trader.ts";
import { UNIT } from "../units/asset.ts";
import { errorMessage, formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";

const CKB_AMOUNT = 10n * UNIT; // the trader pays 10 CKB...
const CWBTC_AMOUNT = UNIT / 10n; // ...for 0.1 cWBTC. A fixed demo rate; the swap service will price from Binance (D17).

// ------------------------------------------------------------ output

const started = Date.now();

function step(n: number, who: string, text: string): void {
  console.log(`\n[${String(Date.now() - started).padStart(6)} ms] ${n}. ${who}: ${text}`);
}

function note(text: string): void {
  console.log(`             ${text}`);
}

function minutesFromNow(timestampMs: bigint): string {
  return `${(Number(timestampMs - BigInt(Date.now())) / 60_000).toFixed(1)} min`;
}

function printBalances(label: string, { ckb, cwbtc }: { ckb: Channel; cwbtc: Channel }): void {
  const side = (c: Channel) =>
    `trader ${formatAmount(fromHex(c.local_balance))} | maker ${formatAmount(fromHex(c.remote_balance))}`;
  note(`${label}: CKB channel   ${side(ckb)} CKB`);
  note(`${label}: cWBTC channel ${side(cwbtc)} cWBTC`);
}

// ------------------------------------------------------------ setup

const makerPubkey = await nodePubkey(maker);
const traderPubkey = await nodePubkey(trader);
const before = await readyChannelPair(trader, makerPubkey);

console.log(`Swap: the trader pays ${formatAmount(CKB_AMOUNT)} CKB for ${formatAmount(CWBTC_AMOUNT)} cWBTC`);

printBalances("before", before);

if (fromHex(before.ckb.local_balance) < CKB_AMOUNT)
  throw new Error("the trader doesn't have enough CKB in the channel");
if (fromHex(before.cwbtc.remote_balance) < CWBTC_AMOUNT)
  throw new Error("the maker doesn't have enough cWBTC in the channel");

const { preimage, paymentHash } = newSecret();

const STOP_AFTER = process.env.STOP_AFTER;
if (STOP_AFTER !== undefined && !["4", "5", "6", "7"].includes(STOP_AFTER))
  throw new Error("STOP_AFTER must be 4, 5, 6 or 7");
function stopHere(n: number): void {
  if (STOP_AFTER !== String(n)) return;
  console.log(`\nSTOP_AFTER=${n}: exiting with no cleanup, as if the process crashed.`);
  console.log(`H = ${paymentHash}`); // never P
  process.exit(2);
}

// Which invoices exist and whether the secret is out, so a failure can clean up safely.
const created: { node: FiberNode; name: string }[] = [];
let secretRevealed = false;

// ------------------------------------------------------------ the swap

try {
  step(1, "trader", "creates the secret P and its hash H = sha256(P)");
  note(`H = ${paymentHash}`);

  step(2, "trader", `creates a hold invoice for ${formatAmount(CWBTC_AMOUNT)} cWBTC with H`);
  const traderInvoice = await createTraderInvoice(paymentHash, "buy", CWBTC_AMOUNT);
  created.push({ node: trader, name: "trader" });
  note(`${traderInvoice.invoice_address.slice(0, 40)}…`);

  step(3, "maker", "checks the trader's invoice");
  const agreed = { paymentHash, traderPubkey, makerPubkey };
  await checkTraderInvoice(traderInvoice.invoice_address, { ...agreed, side: "buy", amount: CWBTC_AMOUNT });
  note(`OK: amount, cWBTC, H, sha256, payee, final expiry at most ${MAKER_MAX_TRADER_FINAL_MS / MINUTE} min`);

  step(4, "maker", `creates a hold invoice for ${formatAmount(CKB_AMOUNT)} CKB with the same H`);
  const makerInvoice = await createMakerInvoice(paymentHash, "buy", CKB_AMOUNT);
  created.push({ node: maker, name: "maker" });
  note(`${makerInvoice.invoice_address.slice(0, 40)}…`);
  stopHere(4);

  step(5, "trader", "checks the maker's invoice and pays it");
  await checkAndPayMakerInvoice(makerInvoice.invoice_address, { ...agreed, side: "buy", amount: CKB_AMOUNT });
  await waitForReceived(maker, trader, paymentHash);
  const traderLock = await findTlc(trader, makerPubkey, "CKB", paymentHash);
  note(`maker's invoice: Received | CKB locked for ${traderLock ? minutesFromNow(fromHex(traderLock.expiry)) : "?"}`);
  stopHere(5);

  step(6, "maker", "works out its deadline, pays the trader's invoice with a capped lock, then checks the real lock");
  const payoutSwap = { paymentHash, traderInvoice: traderInvoice.invoice_address, traderPubkey, side: "buy" as const };
  const plan = await planPayout(payoutSwap);
  assertNoProblems("maker's time check", plan.problems);
  const sent = await sendPayout(payoutSwap, plan);
  // This script's trader hasn't settled yet, so a payment that finished first has failed.
  if (sent.seen === "finished") throw new Error(`the maker's payment ended ${sent.status} before its lock showed`);
  assertNoProblems("maker's check of the real lock", sent.problems);

  await waitForReceived(trader, maker, paymentHash);

  note(`deadline to settle: ${minutesFromNow(plan.deadlineMs)} | outgoing lock capped at ${plan.limitMs / MINUTE} min`);

  note(
    `incoming CKB locked for ${minutesFromNow(plan.incomingLockMs)} | outgoing cWBTC locked for ${minutesFromNow(sent.outgoingLockMs)}`,
  );

  note("OK: the outgoing lock ends within half the maker's remaining time | trader's invoice: Received");
  stopHere(6);

  step(7, "trader", "settles its invoice with P and receives the cWBTC");

  secretRevealed = true;

  await settleTraderInvoice(paymentHash, preimage);

  const makerPayment = await waitForPaymentSuccess(maker, paymentHash);

  note(`trader's invoice: Paid | maker's payment: Success, fee ${makerPayment.fee}`);

  stopHere(7);

  step(8, "maker", "checks the learned secret, then settles its own invoice");

  await settleWithLearnedSecret(paymentHash);

  const traderPayment = await waitForPaymentSuccess(trader, paymentHash);

  note(`OK: sha256(learned P) = H | maker's invoice: Paid | trader's payment: Success, fee ${traderPayment.fee}`);
} catch (err) {
  console.error(`\nSWAP STOPPED: ${errorMessage(err)}`);
  if (secretRevealed) {
    // P is out: the maker must still settle its CKB invoice, or it loses the CKB.
    // recover.ts reads P from the maker's own payment, so we don't print it here.
    console.error("  The secret is revealed. The maker must settle its CKB invoice before its deadline:");
    console.error(`  npm run recover -- ${paymentHash} --watch`);
  } else {
    // Nobody can settle without P, so cancelling gives every held payment back now.
    for (const { node, name } of created) {
      try {
        await cancelInvoice(node, paymentHash);
        console.error(`  cancelled the ${name}'s invoice; any held payment returns to its sender`);
      } catch (e) {
        console.error(`  couldn't cancel the ${name}'s invoice: ${errorMessage(e)}`);
      }
    }
  }
  process.exit(1);
}

// ------------------------------------------------------------ result

const after = await readyChannelPair(trader, makerPubkey);
console.log(`\nDone in ${Date.now() - started} ms.`);
printBalances("after ", after);

const moved = {
  traderCkb: fromHex(after.ckb.local_balance) - fromHex(before.ckb.local_balance),
  makerCkb: fromHex(after.ckb.remote_balance) - fromHex(before.ckb.remote_balance),
  traderCwbtc: fromHex(after.cwbtc.local_balance) - fromHex(before.cwbtc.local_balance),
  makerCwbtc: fromHex(after.cwbtc.remote_balance) - fromHex(before.cwbtc.remote_balance),
};

const expected = { traderCkb: -CKB_AMOUNT, makerCkb: CKB_AMOUNT, traderCwbtc: CWBTC_AMOUNT, makerCwbtc: -CWBTC_AMOUNT };

const wrong = (Object.keys(expected) as (keyof typeof expected)[]).filter((k) => moved[k] !== expected[k]);

if (wrong.length > 0) {
  console.error(
    `Balances moved unexpectedly: ${wrong.map((k) => `${k} ${formatAmount(moved[k] < 0n ? -moved[k] : moved[k])}`).join(", ")}`,
  );
  process.exit(1);
}

console.log(
  `Balances moved as expected: ${formatAmount(CKB_AMOUNT)} CKB trader -> maker, ${formatAmount(CWBTC_AMOUNT)} cWBTC maker -> trader.`,
);
