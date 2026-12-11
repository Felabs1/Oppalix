// Signs and sends a transaction that is already complete (inputs, fee, JoyID's cell deps). It's called
// from a click of its own, so JoyID's popup opens right after the click and isn't blocked.
import type { ccc } from "@ckb-ccc/connector-react";

/** Throws if the wallet changed anything other than the witnesses. */
export async function sendPreparedTx(signer: ccc.Signer, tx: ccc.Transaction): Promise<ccc.Hex> {
  const signed = await signer.signOnlyTransaction(tx);
  if (signed.hash() !== tx.hash()) throw new Error("The wallet changed the transaction, so it wasn't sent.");
  return signer.client.sendTransaction(signed);
}
