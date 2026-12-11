// The browser node's own CKB (W5): where it is, and topping it up from the wallet in one ordinary transfer.
// The node's CKB address is the lock nodeInfo() returns as default_funding_lock_script (fiber-js 0.10.1's
// types; the docs don't describe the field). The transfer follows the docs' CCC pattern: add the inputs,
// then the fee. https://docs.nervos.org/docs/dapp/create-token
import { ccc } from "@ckb-ccc/connector-react";
import { cccA } from "@ckb-ccc/connector-react/advanced";
import type { Fiber } from "@nervosnetwork/fiber-js";

export async function nodeLock(fiber: Fiber): Promise<ccc.Script> {
  const { default_funding_lock_script } = await fiber.nodeInfo();
  return cccA.JsonRpcTransformers.scriptTo(default_funding_lock_script as cccA.JsonRpcScript);
}

export type TopUpTx = { tx: ccc.Transaction; ckb: bigint; fee: bigint };

/** Builds the transfer in its own click, so JoyID's popup can open right after the next one. */
export async function buildTopUp(signer: ccc.Signer, lock: ccc.Script, shannons: bigint): Promise<TopUpTx> {
  const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: shannons }] });
  await tx.completeInputsByCapacity(signer);
  // CCC takes the fee rate from the CKB node. JoyID's prepareTransaction, run here, sizes the fee for its
  // own larger signature.
  await tx.completeFeeBy(signer);
  return { tx, ckb: shannons, fee: await tx.getFee(signer.client) };
}
