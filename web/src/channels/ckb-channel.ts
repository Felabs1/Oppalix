// The trader's CKB channel with our maker, opened with external funding (D24): the browser node
// negotiates it, and the trader's wallet funds and signs it. The maker accepts automatically and adds
// its 100 CKB reserve, as in P0-2. Steps from https://www.fiber.world/docs/build/sdk/wasm-node:
// connect to the peer, open with external funding, have the wallet sign, then submit.
import type { Channel, Fiber, OpenChannelWithExternalFundingResult } from "@nervosnetwork/fiber-js";
import { formatAmount } from "../../../swap/units/format.ts";
import { connectToMaker, MAKER } from "../fiber/maker.ts";
import type { FundingLock } from "../wallet/funding.ts";

/** 100 CKB to spend plus the channel's 100 CKB reserve (D24). */
export const MIN_CHANNEL_CKB = 200n;
const SHANNONS_PER_CKB = 100_000_000n;

// Shannons per 1000 bytes. Fiber sizes the funding fee for a 65-byte secp256k1 signature, at 1000 by
// default (v0.10.1 source: funding_tx.rs, DEFAULT_FEE_RATE), which is exactly CKB's minimum. A JoyID
// signature takes 347 bytes (measured on Testnet transaction 0x43d2a2cc…fc8b), so at the default the
// signed transaction falls below the minimum and CKB rejects it. Three times the minimum covers the
// extra 282 bytes for any funding transaction over 141 bytes; it adds about 0.00002 CKB.
const FUNDING_FEE_RATE = 3_000n;

/** "250" -> 250n. Whole CKB only, at least MIN_CHANNEL_CKB. */
export function parseChannelCkb(text: string): bigint {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) throw new Error("Enter a whole number of CKB");
  const ckb = BigInt(trimmed);
  if (ckb < MIN_CHANNEL_CKB) throw new Error(`A channel needs at least ${MIN_CHANNEL_CKB} CKB`);
  return ckb;
}

// Room for the funding fee, which is about 0.00002 CKB at FUNDING_FEE_RATE: 0.001 CKB covers it many times.
const FEE_ROOM = 100_000n;

/**
 * Throws, before the maker is asked, if the wallet's free CKB can't fund a channel of `ckb`. Free CKB is
 * CCC's getBalance: plain cells only. Testers' openings failed on this on 2026-12-16 (PROJECT_STATE).
 */
export function checkWalletCovers(walletShannons: bigint, ckb: bigint): void {
  if (walletShannons >= ckb * SHANNONS_PER_CKB + FEE_ROOM) return;
  const canPutInLess = walletShannons >= MIN_CHANNEL_CKB * SHANNONS_PER_CKB + FEE_ROOM;
  throw new Error(
    `Your wallet has ${formatAmount(walletShannons)} CKB free, and this channel needs ${ckb} CKB plus a small fee. ` +
      `Get free Testnet CKB at faucet.nervos.org${canPutInLess ? ", or put in less" : ""}.`,
  );
}

/** Whether a channel carries plain CKB (no token). */
export const isCkbChannel = (channel: Channel): boolean => !channel.funding_udt_type_script;

/** Negotiates a CKB channel with the maker, funded by the wallet's lock. Returns the transaction to sign. */
export async function prepareCkbChannel(
  fiber: Fiber,
  ckb: bigint,
  wallet: FundingLock,
): Promise<OpenChannelWithExternalFundingResult> {
  await connectToMaker(fiber);
  return fiber.openChannelWithExternalFunding({
    pubkey: MAKER.pubkey,
    funding_amount: `0x${(ckb * SHANNONS_PER_CKB).toString(16)}`,
    funding_fee_rate: `0x${FUNDING_FEE_RATE.toString(16)}`,
    // As in the docs' external funding example
    public: true,
    // The trader's balance goes back to their wallet when the channel closes.
    shutdown_script: wallet.funding_lock_script,
    ...wallet,
  });
}
