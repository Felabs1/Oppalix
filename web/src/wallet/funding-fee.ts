// The last check before a funding transaction is submitted (W4, 2026-12-11): does its fee meet CKB's
// minimum? After submitSignedFundingTx an opening can't be abandoned, so a transaction CKB refuses for
// its fee would leave it stuck; before that, abandonChannel still works (fiber.world External Funding).
// CKB's rule (source: tx-pool/src/util.rs, check_tx_fee): fee >= min_fee_rate x size / 1000, where size
// is the serialized size in the block, i.e. CCC's toBytes().length + 4. Both Testnet nodes use a
// min_fee_rate of 1000 shannons per 1000 bytes (tx_pool_info, 2026-12-11).
import type { ccc } from "@ckb-ccc/connector-react";

const CKB_MIN_FEE_RATE = 1_000n;
// The maker signs its own inputs after the trader submits, so their witnesses may still be empty now.
// Fiber budgets 85 bytes for each: a WitnessArgs holding a 65-byte secp256k1 signature (v0.10.1 source:
// funding_tx.rs, secp_sighash_placeholder_witness). Count that for every empty witness, plus a 4-byte
// length header for every witness not there at all. Overcounting only makes the check stricter.
const SIGNATURE_WITNESS_BYTES = 85;
const WITNESS_HEADER_BYTES = 4;

/** How many bytes the transaction may still grow by when the other inputs are signed. */
export function unsignedWitnessBytes(inputs: number, witnesses: readonly string[]): number {
  let bytes = 0;
  for (let i = 0; i < inputs; i++) {
    const witness = witnesses[i];
    if (witness === undefined) bytes += WITNESS_HEADER_BYTES + SIGNATURE_WITNESS_BYTES;
    else if (witness === "0x") bytes += SIGNATURE_WITNESS_BYTES;
  }
  return bytes;
}

/** CKB's minimum fee, in shannons, for a transaction of this many bytes (rounded up). */
export function minFee(sizeBytes: number): bigint {
  return (BigInt(sizeBytes) * CKB_MIN_FEE_RATE + 999n) / 1000n;
}

/** Throws, without sending anything, if the signed funding transaction pays less than CKB's minimum. */
export async function checkFundingFee(client: ccc.Client, tx: ccc.Transaction): Promise<void> {
  const size = tx.toBytes().length + 4 + unsignedWitnessBytes(tx.inputs.length, tx.witnesses);
  const fee = await tx.getFee(client);
  const needed = minFee(size);
  if (fee < needed) {
    throw new Error(
      `The funding transaction's fee (${fee} shannons) is below CKB's minimum of ${needed} for its ${size} bytes, so it wasn't sent.`,
    );
  }
}
