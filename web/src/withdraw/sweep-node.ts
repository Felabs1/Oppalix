// Sending what the browser node's own key holds back to the wallet (D30). That key can hold CKB left after
// it paid the cWBTC channel's reserve (W5), and, after a force close, the trader's share of the channel:
// Fiber's watchtower settles it to the node's own key, cWBTC included (test B, 2026-12-12). The transfer
// follows the docs' CCC token example: collect the token cells, put their total in one output, add xUDT's
// cell deps, then the fee. https://docs.nervos.org/docs/dapp/create-token
import { ccc } from "@ckb-ccc/connector-react";
import { CWBTC_TYPE } from "../channels/cwbtc-channel.ts";
import { cwbtcCells } from "../holdings/wallet-cwbtc.ts";

export type Sweep = {
  tx: ccc.Transaction;
  /** CKB that lands in the wallet, in shannons, with the cWBTC cell's own capacity. */
  ckb: bigint;
  /** cWBTC units that land in the wallet. */
  cwbtc: bigint;
  fee: bigint;
};

/**
 * Builds a transfer of every cell `from` holds, plain and cWBTC, to `to`. Returns undefined when there's
 * nothing to send. Throws if what's there can't pay for a cell of its own in the wallet (1 CKB per byte).
 */
export async function buildSweep(from: ccc.Signer, to: ccc.ScriptLike): Promise<Sweep | undefined> {
  const tx = ccc.Transaction.from({});
  // Only exact cWBTC cells: the search's type filter matches by prefix, and any other token taken in here
  // would have no output of its own, so it would be lost.
  let tokenCells = 0;
  for await (const cell of cwbtcCells(from)) {
    tx.addInput(cell);
    tokenCells += 1;
  }
  const cwbtc = tokenCells > 0 ? await tx.getInputsUdtBalance(from.client, CWBTC_TYPE) : 0n;
  if (tokenCells > 0) {
    // No capacity given: CCC gives the output the smallest capacity its lock, type and data need.
    tx.addOutput({ lock: to, type: CWBTC_TYPE }, ccc.numLeToBytes(cwbtc, 16));
    // cWBTC is an xUDT token (its code hash is xUDT's on Testnet).
    await tx.addCellDepsOfKnownScripts(from.client, ccc.KnownScript.XUdt);
  }
  const plainCells = await tx.completeInputsAll(from);
  if (tokenCells + plainCells === 0) return undefined;
  // Everything left after the fee goes to the wallet as change.
  try {
    await tx.completeFeeChangeToLock(from, to);
  } catch (error) {
    if (!(error instanceof ccc.ErrorTransactionInsufficientCapacity)) throw error;
    const held = ccc.fixedPointToString(await tx.getInputsCapacity(from.client));
    // A cell needs 1 CKB per byte it occupies (docs.nervos.org, Cell model): 63 CKB for the JoyID lock we test with.
    const least = ccc.CellOutput.from({ lock: to }).occupiedSize;
    throw new Error(
      `your node holds ${held} CKB, too little for a cell of its own in your wallet (${least} CKB or more)`,
    );
  }
  return { tx, ckb: tx.getOutputsCapacity(), cwbtc, fee: await tx.getFee(from.client) };
}

/** Checks the key is the node's (its lock is the node's CKB address), then builds the sweep with it. */
export async function nodeSweep(
  client: ccc.Client,
  nodeKey: Uint8Array,
  nodeLock: ccc.Script,
  to: ccc.ScriptLike,
): Promise<{ signer: ccc.SignerCkbPrivateKey; sweep: Sweep | undefined }> {
  const signer = new ccc.SignerCkbPrivateKey(client, nodeKey);
  const { script } = await signer.getAddressObjSecp256k1();
  if (!script.eq(nodeLock))
    throw new Error("the stored CKB key doesn't match your node's address, so nothing was sent");
  return { signer, sweep: await buildSweep(signer, to) };
}

/** Signs with the node's key and sends. No wallet popup: the node's key isn't the wallet's. */
export async function sendSweep(signer: ccc.Signer, sweep: Sweep): Promise<ccc.Hex> {
  return signer.sendTransaction(sweep.tx);
}
