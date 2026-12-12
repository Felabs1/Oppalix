// The cWBTC a signer's addresses hold: the wallet's, for "Your balances", and the node's, for the transfer to
// the wallet (D30). A withdrawal returns the cWBTC channel's tokens and its 185 CKB reserve as one cWBTC cell,
// which the wallet's plain CKB balance doesn't count. The docs' token transfer finds a holder's token cells
// by the holder's lock and the token's type script (https://docs.nervos.org/docs/dapp/create-token).
// A cell's amount is the uint128 at the start of its data
// (https://docs.nervos.org/docs/assets-token-standards/xudt), which CCC's udtBalanceFrom reads.
import { ccc } from "@ckb-ccc/connector-react";
import { CWBTC_TYPE } from "../channels/cwbtc-channel.ts";

export type WalletCwbtc = {
  /** cWBTC units, 8 decimals. */
  units: bigint;
  /** The CKB those cells hold as their capacity, in shannons. It isn't plain CKB while the tokens sit there. */
  ckb: bigint;
};

/**
 * The cWBTC cells the signer's addresses hold, with their data. The search's type filter matches by prefix
 * (CKB's indexer does, and so does CCC 1.24.0's own filter), so each cell's type is checked exactly: a longer
 * script that starts with cWBTC's isn't cWBTC.
 */
export async function* cwbtcCells(signer: Pick<ccc.Signer, "findCells">): AsyncGenerator<ccc.Cell> {
  for await (const cell of signer.findCells({ script: CWBTC_TYPE }, true)) {
    if (cell.cellOutput.type?.eq(CWBTC_TYPE)) yield cell;
  }
}

/** Sums the cWBTC cells the signer's addresses hold. */
export async function readWalletCwbtc(signer: Pick<ccc.Signer, "findCells">): Promise<WalletCwbtc> {
  let units = 0n;
  let ckb = 0n;
  for await (const cell of cwbtcCells(signer)) {
    units += ccc.udtBalanceFrom(cell.outputData);
    ckb += cell.cellOutput.capacity;
  }
  return { units, ckb };
}
