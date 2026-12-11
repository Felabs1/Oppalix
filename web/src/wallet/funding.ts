// The wallet's part in external funding (D7, D24): it names the lock that funds the channel, and
// signs the funding transaction Fiber builds. The docs' rule: once Fiber returns unsigned_funding_tx
// its structure is frozen, and the wallet may only add witnesses.
// https://www.fiber.world/docs/concept/channels/external-funding
// JoyID details are from the signer's source (@ckb-ccc/joy-id 1.2.8, src/ckb/index.ts): its
// signOnlyTransaction only fills witnesses, while the JoyID cell deps a transaction needs are added by
// prepareTransaction, which a frozen transaction can't go through. So Fiber gets those deps up front.
import { ccc } from "@ckb-ccc/connector-react";
import { cccA } from "@ckb-ccc/connector-react/advanced";
import type { CkbJsonRpcTransaction, OpenChannelWithExternalFundingParams } from "@nervosnetwork/fiber-js";
import { checkFundingFee } from "./funding-fee.ts";

export type FundingLock = Required<
  Pick<OpenChannelWithExternalFundingParams, "funding_lock_script" | "funding_lock_script_cell_deps">
>;

/** The wallet's lock and the cell deps its inputs need, in Fiber's RPC format. JoyID wallets only. */
export async function walletFundingLock(signer: ccc.Signer): Promise<FundingLock> {
  const { script } = await signer.getRecommendedAddressObj();
  const joyId = await signer.client.getKnownScript(ccc.KnownScript.JoyId);
  if (script.codeHash !== joyId.codeHash || script.hashType !== joyId.hashType) {
    throw new Error("Only JoyID wallets can fund channels for now");
  }
  // JoyID upgrades its contract cells in place (type-id), so the outpoints CCC ships go stale; on
  // 2026-12-11 one already had been, and CKB rejected the funding transaction. getCellDeps finds the
  // current cell through each dep's type-id. Check they're live before the user signs anything.
  const cellDeps = await signer.client.getCellDeps(joyId.cellDeps);
  for (const dep of cellDeps) {
    if (!(await signer.client.getCellLive(dep.outPoint, false))) {
      throw new Error(`JoyID's contract cell ${dep.outPoint.txHash}:${dep.outPoint.index} isn't live on Testnet`);
    }
  }
  return {
    funding_lock_script: cccA.JsonRpcTransformers.scriptFrom(script),
    funding_lock_script_cell_deps: cellDeps.map((dep) => cccA.JsonRpcTransformers.cellDepFrom(dep)),
  };
}

/**
 * The funding transaction with the wallet's signatures added, checked and ready to submit. Throws if
 * the wallet changed anything but the witnesses, or if the fee is below CKB's minimum.
 */
export async function signFundingTx(
  signer: ccc.Signer,
  unsigned: CkbJsonRpcTransaction,
): Promise<CkbJsonRpcTransaction> {
  // Same JSON-RPC shape; Fiber's type only spells dep_type as a plain string instead of "code" | "dep_group".
  const tx = cccA.JsonRpcTransformers.transactionTo(unsigned as cccA.JsonRpcTransaction);
  const signed = await signer.signOnlyTransaction(tx);
  // A transaction's hash covers everything except witnesses, so an equal hash means only witnesses changed.
  if (signed.hash() !== tx.hash()) throw new Error("The wallet changed the funding transaction, so it wasn't sent.");
  await checkFundingFee(signer.client, signed);
  return { ...unsigned, witnesses: signed.witnesses };
}
