// Cancels a channel opening whose signed funding transaction can never confirm (W4, 2026-12-11).
// After submitSignedFundingTx, abandonChannel can't cancel the opening. The docs' recovery is to spend
// one of the funding inputs in another wallet transaction; once that confirms, Fiber closes the opening
// with FUNDING_ABORTED. https://www.fiber.world/docs/concept/channels/external-funding
// Only the browser saw which cells were inputs, so this moves all the wallet's plain CKB cells back to
// the wallet's own address, which is sure to include them.
import { ccc } from "@ckb-ccc/connector-react";

export type CancelTx = { tx: ccc.Transaction; inputs: number; ckb: bigint; fee: bigint };

/** Builds the transaction. Built in its own click so JoyID's popup opens right after the next one. */
export async function buildCancelTx(signer: ccc.Signer): Promise<CancelTx> {
  const { script } = await signer.getRecommendedAddressObj();
  const tx = ccc.Transaction.from({ outputs: [{ lock: script }] });
  // CCC's default filter: cells with no type script and no data, so tokens and other cells stay put.
  const inputs = await tx.completeInputsAll(signer);
  if (inputs === 0) throw new Error("Your wallet has no plain CKB cells, so there's nothing to cancel with.");
  // Puts what's left after the fee into the one output. Also prepares JoyID's cell deps and witness.
  await tx.completeFeeChangeToOutput(signer, 0);
  return { tx, inputs, ckb: tx.outputs[0].capacity, fee: await tx.getFee(signer.client) };
}

/** Signs in JoyID and sends. Throws if the wallet changed anything other than the witnesses. */
export async function sendCancelTx(signer: ccc.Signer, { tx }: CancelTx): Promise<ccc.Hex> {
  const signed = await signer.signOnlyTransaction(tx);
  if (signed.hash() !== tx.hash()) throw new Error("The wallet changed the transaction, so it wasn't sent.");
  return signer.client.sendTransaction(signed);
}
