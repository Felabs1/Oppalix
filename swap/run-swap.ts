// P0-3: one complete swap between our two local Testnet nodes.
// The trader sells CKB and buys cWBTC, using two hold invoices locked to the
// same SHA-256 payment hash. See ARCHITECTURE.md, "Swap flow".
//
// Usage: npm run swap
// Needs both nodes running and connected, and the two channels from README step 6.
//
// The script plays both roles because both nodes are on this machine. Later the
// trader's steps move to the browser app and the maker's to the swap service.

import { FiberNode, fromHex, toHex } from "./rpc.ts";
import {
  CWBTC,
  type Invoice,
  PRIVACY_PADDING_MS,
  assertNoProblems,
  checkExpiryOrder,
  checkInvoice,
  checkPreimage,
  finalExpiryDeltaMs,
  invoiceExpiresAtMs,
  makerDeadlineMs,
  newSecret,
  outgoingLockLimit,
} from "./checks.ts";

// ------------------------------------------------------------ settings

const maker = new FiberNode("maker", process.env.MAKER_RPC ?? "http://127.0.0.1:8227");
const trader = new FiberNode("trader", process.env.TRADER_RPC ?? "http://127.0.0.1:8237");

const UNIT = 100_000_000n; // both CKB (shannons) and cWBTC use 8 decimals
const CKB_AMOUNT = 10n * UNIT; // the trader pays 10 CKB...
const CWBTC_AMOUNT = UNIT / 10n; // ...for 0.1 cWBTC. Placeholder rate until O4 (price source).

// How long each payment stays locked if the swap fails. Every lock is the
// invoice's final expiry plus Fiber's privacy padding (exactly 4 h when the
// payer's tlc_expiry_limit is under final expiry + 8 h). See checks.ts, "timing".
const MINUTE = 60_000n;
const HOUR = 60n * MINUTE;
// The trader's cWBTC invoice: the docs' minimum final expiry, 160 min.
// The maker's payment to it is locked 160 min + 4 h = 6 h 40 min.
const TRADER_FINAL_EXPIRY_MS = 160n * MINUTE;
const TRADER_INVOICE_EXPIRY_S = 60n * 60n; // the trader settles within 1 h or not at all
// The maker's CKB invoice: 12 h. The trader's payment to it is locked 12 h + 4 h = 16 h,
// so half of it (8 h) covers the maker's 6 h 40 min payment with 1 h 20 min to spare
// (the docs' Cross-Chain Hub rule). The invoice expiry is 16 h too, because a node
// releases a held payment once its own invoice expires.
const MAKER_FINAL_EXPIRY_MS = 12n * HOUR;
const MAKER_INVOICE_EXPIRY_S = 16n * 60n * 60n;
// The trader caps its own CKB lock: 12 h + 4 h padding + 10 min slack.
const TRADER_TLC_EXPIRY_LIMIT_MS = MAKER_FINAL_EXPIRY_MS + PRIVACY_PADDING_MS + 10n * MINUTE;
// The longest final expiry the maker accepts from the trader: its outgoing lock
// (final + padding) must fit in half of its own 16 h.
const MAKER_MAX_TRADER_FINAL_MS = (MAKER_FINAL_EXPIRY_MS + PRIVACY_PADDING_MS) / 2n - PRIVACY_PADDING_MS;

// ------------------------------------------------------------ RPC result shapes

type NodeInfo = { pubkey: string };
type Tlc = { payment_hash: string; amount: string; expiry: string };
type Channel = {
  channel_id: string;
  pubkey: string;
  state: { state_name: string };
  funding_udt_type_script: { code_hash: string; args: string } | null;
  local_balance: string;
  remote_balance: string;
  pending_tlcs: Tlc[];
};
type InvoiceResult = { invoice_address: string; invoice: Invoice };
type InvoiceStatus = "Open" | "Received" | "Paid" | "Cancelled" | "Expired";
type Payment = { status: "Created" | "Inflight" | "Success" | "Failed"; payment_preimage?: string | null; failed_error?: string | null; fee: string };

// ------------------------------------------------------------ helpers

const started = Date.now();
function step(n: number, who: string, text: string): void {
  console.log(`\n[${String(Date.now() - started).padStart(6)} ms] ${n}. ${who}: ${text}`);
}
function note(text: string): void {
  console.log(`             ${text}`);
}

/** 1000000000n -> "10" ; 10000000n -> "0.1" */
function fmt(units: bigint): string {
  const whole = units / UNIT;
  const frac = (units % UNIT).toString().padStart(8, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** Polls until `check` returns a value. `check` throws to stop early on a final failure. */
async function waitFor<T>(what: string, check: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (; ;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function invoiceStatus(node: FiberNode, paymentHash: string): Promise<InvoiceStatus> {
  return (await node.call<{ status: InvoiceStatus }>("get_invoice", { payment_hash: paymentHash })).status;
}

async function payment(node: FiberNode, paymentHash: string): Promise<Payment> {
  return node.call<Payment>("get_payment", { payment_hash: paymentHash });
}

/** Waits for an invoice to reach `status`, failing fast if the payer's payment fails. */
function waitForInvoice(receiver: FiberNode, payer: FiberNode, paymentHash: string, status: InvoiceStatus): Promise<InvoiceStatus> {
  return waitFor(`${receiver.name}'s invoice to become ${status}`, async () => {
    const s = await invoiceStatus(receiver, paymentHash);
    if (s === status) return s;
    if (s === "Cancelled" || s === "Expired") throw new Error(`${receiver.name}'s invoice is ${s}`);
    const p = await payment(payer, paymentHash);
    if (p.status === "Failed") throw new Error(`${payer.name}'s payment failed: ${p.failed_error ?? "no reason given"}`);
    return undefined;
  });
}

/** Waits for a payment to end; throws if it fails. */
function waitForPaymentSuccess(payer: FiberNode, paymentHash: string): Promise<Payment> {
  return waitFor(`${payer.name}'s payment to succeed`, async () => {
    const p = await payment(payer, paymentHash);
    if (p.status === "Success") return p;
    if (p.status === "Failed") throw new Error(`${payer.name}'s payment failed: ${p.failed_error ?? "no reason given"}`);
    return undefined;
  });
}

function isCwbtc(c: Channel): boolean {
  return c.funding_udt_type_script?.code_hash === CWBTC.code_hash && c.funding_udt_type_script.args === CWBTC.args;
}

/** The trader's two ready channels with the maker: [CKB, cWBTC]. */
async function traderChannels(makerPubkey: string): Promise<{ ckb: Channel; cwbtc: Channel }> {
  const { channels } = await trader.call<{ channels: Channel[] }>("list_channels", { pubkey: makerPubkey });
  const ready = channels.filter((c) => c.state.state_name === "ChannelReady");
  const ckb = ready.find((c) => c.funding_udt_type_script === null);
  const cwbtc = ready.find(isCwbtc);
  if (!ckb || !cwbtc) throw new Error("the trader needs a ready CKB channel and a ready cWBTC channel with the maker (README step 6)");
  return { ckb, cwbtc };
}

/** The pending TLC with this payment hash in the node's CKB or cWBTC channel with `peer`. */
async function findTlc(node: FiberNode, peer: string, asset: "CKB" | "cWBTC", paymentHash: string): Promise<Tlc> {
  const { channels } = await node.call<{ channels: Channel[] }>("list_channels", { pubkey: peer });
  const channel = channels.find((c) => (asset === "CKB" ? c.funding_udt_type_script === null : isCwbtc(c)));
  const tlc = channel?.pending_tlcs.find((t) => t.payment_hash === paymentHash);
  if (!tlc) throw new Error(`${node.name} can't find the ${asset} payment for this swap in its channels`);
  return tlc;
}

function minutesLeft(expiryHex: string, nowMs: bigint): string {
  return `${(Number(fromHex(expiryHex) - nowMs) / 60_000).toFixed(1)} min`;
}

function printBalances(label: string, ch: { ckb: Channel; cwbtc: Channel }): void {
  note(`${label}: CKB channel   trader ${fmt(fromHex(ch.ckb.local_balance))} | maker ${fmt(fromHex(ch.ckb.remote_balance))} CKB`);
  note(`${label}: cWBTC channel trader ${fmt(fromHex(ch.cwbtc.local_balance))} | maker ${fmt(fromHex(ch.cwbtc.remote_balance))} cWBTC`);
}

// ------------------------------------------------------------ the swap

const makerPubkey = (await maker.call<NodeInfo>("node_info")).pubkey;
const traderPubkey = (await trader.call<NodeInfo>("node_info")).pubkey;
const before = await traderChannels(makerPubkey);

console.log(`Swap: the trader pays ${fmt(CKB_AMOUNT)} CKB for ${fmt(CWBTC_AMOUNT)} cWBTC`);
printBalances("before", before);
if (fromHex(before.ckb.local_balance) < CKB_AMOUNT) throw new Error("the trader doesn't have enough CKB in the channel");
if (fromHex(before.cwbtc.remote_balance) < CWBTC_AMOUNT) throw new Error("the maker doesn't have enough cWBTC in the channel");

// Which invoices exist and whether the secret is out, so a failure can clean up safely.
let traderInvoiceCreated = false;
let makerInvoiceCreated = false;
let secretRevealed = false;

const { preimage, paymentHash } = newSecret();

try {
  step(1, "trader", "creates the secret P and its hash H = sha256(P)");
  note(`H = ${paymentHash}`);

  step(2, "trader", `creates a hold invoice for ${fmt(CWBTC_AMOUNT)} cWBTC with H`);
  const traderInvoice = await trader.call<InvoiceResult>("new_invoice", {
    amount: toHex(CWBTC_AMOUNT),
    currency: "Fibt",
    description: "Oppalix swap: cWBTC to the trader",
    payment_hash: paymentHash, // no preimage, so this is a hold invoice
    hash_algorithm: "sha256",
    expiry: toHex(TRADER_INVOICE_EXPIRY_S),
    final_expiry_delta: toHex(TRADER_FINAL_EXPIRY_MS),
    udt_type_script: CWBTC,
  });
  traderInvoiceCreated = true;
  note(`${traderInvoice.invoice_address.slice(0, 40)}…`);

  step(3, "maker", "checks the trader's invoice");
  const seenByMaker = (await maker.call<{ invoice: Invoice }>("parse_invoice", { invoice: traderInvoice.invoice_address })).invoice;
  assertNoProblems("maker's check of the trader's invoice", checkInvoice(seenByMaker, {
    amount: CWBTC_AMOUNT,
    asset: CWBTC,
    paymentHash,
    payee: traderPubkey,
    maxFinalExpiryDeltaMs: MAKER_MAX_TRADER_FINAL_MS,
    minRemainingMs: 30n * MINUTE,
    nowMs: BigInt(Date.now()),
  }));
  note(`OK: amount, cWBTC, H, sha256, payee, final expiry at most ${MAKER_MAX_TRADER_FINAL_MS / MINUTE} min`);

  step(4, "maker", `creates a hold invoice for ${fmt(CKB_AMOUNT)} CKB with the same H`);
  const makerInvoice = await maker.call<InvoiceResult>("new_invoice", {
    amount: toHex(CKB_AMOUNT),
    currency: "Fibt",
    description: "Oppalix swap: CKB to the maker",
    payment_hash: paymentHash,
    hash_algorithm: "sha256",
    expiry: toHex(MAKER_INVOICE_EXPIRY_S),
    final_expiry_delta: toHex(MAKER_FINAL_EXPIRY_MS),
  });
  makerInvoiceCreated = true;
  note(`${makerInvoice.invoice_address.slice(0, 40)}…`);

  step(5, "trader", "checks the maker's invoice and pays it");
  const seenByTrader = (await trader.call<{ invoice: Invoice }>("parse_invoice", { invoice: makerInvoice.invoice_address })).invoice;
  assertNoProblems("trader's check of the maker's invoice", checkInvoice(seenByTrader, {
    amount: CKB_AMOUNT,
    asset: null,
    paymentHash,
    payee: makerPubkey,
    // The trader's lock is this final expiry plus the 4 h padding, capped by its tlc_expiry_limit.
    maxFinalExpiryDeltaMs: TRADER_TLC_EXPIRY_LIMIT_MS - PRIVACY_PADDING_MS,
    minRemainingMs: 30n * MINUTE,
    nowMs: BigInt(Date.now()),
  }));
  // An invoice's final expiry is only a minimum: by default the payer's node
  // adds a random padding of up to 14 days in total. Our first runs measured
  // 5 to 7 days. tlc_expiry_limit caps it (send_payment in
  // https://www.fiber.world/docs/api-reference/payments/payment).
  await trader.call<Payment>("send_payment", {
    invoice: makerInvoice.invoice_address,
    final_tlc_expiry_delta: toHex(MAKER_FINAL_EXPIRY_MS),
    tlc_expiry_limit: toHex(TRADER_TLC_EXPIRY_LIMIT_MS),
  });

  await waitForInvoice(maker, trader, paymentHash, "Received");

  const traderLock = await findTlc(trader, makerPubkey, "CKB", paymentHash);

  note(`maker's invoice: Received | trader's payment: ${(await payment(trader, paymentHash)).status}, CKB locked for ${minutesLeft(traderLock.expiry, BigInt(Date.now()))}`);

  step(6, "maker", "works out its deadline, pays the trader's invoice with a capped lock, then checks the real lock");
  const incoming = await findTlc(maker, traderPubkey, "CKB", paymentHash);
  const makerInvoiceExpiry = invoiceExpiresAtMs(makerInvoice.invoice);
  if (makerInvoiceExpiry === undefined) throw new Error("the maker's own invoice has no expiry");
  const deadline = makerDeadlineMs({ incomingTlcExpiryMs: fromHex(incoming.expiry), makerInvoiceExpiresAtMs: makerInvoiceExpiry });
  const outgoingDelta = finalExpiryDeltaMs(seenByMaker);
  const { limitMs, problems } = outgoingLockLimit({ makerDeadlineMs: deadline, outgoingFinalExpiryDeltaMs: outgoingDelta, nowMs: BigInt(Date.now()) });
  assertNoProblems("maker's time check", problems);
  note(`deadline to settle: ${minutesLeft(toHex(deadline), BigInt(Date.now()))} | outgoing lock capped at ${Number(limitMs / MINUTE)} min`);


  await maker.call<Payment>("send_payment", {
    invoice: traderInvoice.invoice_address,
    final_tlc_expiry_delta: toHex(outgoingDelta),
    tlc_expiry_limit: toHex(limitMs),
  });
  await waitForInvoice(trader, maker, paymentHash, "Received");
  const outgoing = await findTlc(maker, traderPubkey, "cWBTC", paymentHash);
  const nowMs = BigInt(Date.now());
  note(`incoming CKB locked for ${minutesLeft(incoming.expiry, nowMs)} | outgoing cWBTC locked for ${minutesLeft(outgoing.expiry, nowMs)}`);
  assertNoProblems("maker's check of the real lock", checkExpiryOrder({
    makerDeadlineMs: deadline,
    outgoingTlcExpiryMs: fromHex(outgoing.expiry),
    nowMs,
  }));
  note("OK: the outgoing lock ends within half the maker's remaining time");
  note(`trader's invoice: Received | maker's payment: ${(await payment(maker, paymentHash)).status}`);

  step(7, "trader", "settles its invoice with P and receives the cWBTC");
  secretRevealed = true;
  await trader.call("settle_invoice", { payment_hash: paymentHash, payment_preimage: preimage });
  await waitFor("the trader's invoice to become Paid", async () => ((await invoiceStatus(trader, paymentHash)) === "Paid" ? true : undefined));
  const makerPayment = await waitForPaymentSuccess(maker, paymentHash);
  note(`trader's invoice: Paid | maker's payment: Success, fee ${makerPayment.fee}`);

  step(8, "maker", "checks the learned secret, then settles its own invoice");
  const learned = makerPayment.payment_preimage;
  assertNoProblems("maker's preimage check", checkPreimage(learned, paymentHash));
  note("OK: sha256(learned P) = H");
  await maker.call("settle_invoice", { payment_hash: paymentHash, payment_preimage: learned });
  await waitFor("the maker's invoice to become Paid", async () => ((await invoiceStatus(maker, paymentHash)) === "Paid" ? true : undefined));
  const traderPayment = await waitForPaymentSuccess(trader, paymentHash);
  note(`maker's invoice: Paid | trader's payment: Success, fee ${traderPayment.fee}`);
} catch (err) {
  console.error(`\nSWAP STOPPED: ${(err as Error).message}`);
  if (!secretRevealed) {
    // Nobody can settle without P, so cancelling releases every held payment now
    // instead of at expiry (the docs: cancel_invoice returns held TLCs to the sender).
    for (const [node, created] of [[maker, makerInvoiceCreated], [trader, traderInvoiceCreated]] as const) {
      if (!created) continue;
      try {
        await node.call("cancel_invoice", { payment_hash: paymentHash });
        console.error(`  cancelled ${node.name}'s invoice; any held payment returns to its sender`);
      } catch (e) {
        console.error(`  couldn't cancel ${node.name}'s invoice: ${(e as Error).message}`);
      }
    }
  } else {
    // P is out: the maker must still settle its CKB invoice, or it loses the CKB.
    console.error("  The secret is revealed. The maker must settle its CKB invoice before it expires:");
    console.error(`  bin/fnn-cli invoice settle_invoice --payment-hash ${paymentHash} --payment-preimage ${preimage}`);
  }
  process.exit(1);
}

// ------------------------------------------------------------ result

const after = await traderChannels(makerPubkey);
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
  console.error(`Balances moved unexpectedly: ${wrong.map((k) => `${k} ${fmt(moved[k] < 0n ? -moved[k] : moved[k])}`).join(", ")}`);
  process.exit(1);
}
console.log(`Balances moved as expected: ${fmt(CKB_AMOUNT)} CKB trader -> maker, ${fmt(CWBTC_AMOUNT)} cWBTC maker -> trader.`);
