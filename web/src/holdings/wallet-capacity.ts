// Every CKB in the connected wallet, whatever its cells hold (D31). JoyID counts the capacity of all the
// wallet's cells, DOBs and other tokens included, while CCC's getBalance counts plain cells only. This asks
// CKB's indexer for the live cells' capacity by the wallet's lock, with no filter: get_cells_capacity,
// "Returns the live cells capacity by the lock or type script" (CKB RPC reference, Indexer module,
// https://github.com/nervosnetwork/ckb/blob/develop/rpc/README.md). It walks the signer's addresses as CCC's
// own getBalance does. On 2026-12-12 it returned 180,482.68965975 CKB for Felix's JoyID lock: the sum of all
// 22 of its cells, and JoyID's own figure.
import type { ccc } from "@ckb-ccc/connector-react";

/** The CKB in all the signer's cells, in shannons. */
export async function readWalletCapacity(signer: Pick<ccc.Signer, "client" | "getAddressObjs">): Promise<bigint> {
  let total = 0n;
  for (const { script } of await signer.getAddressObjs()) {
    total += await signer.client.getCellsCapacity({ script, scriptType: "lock", scriptSearchMode: "exact" });
  }
  return total;
}

/**
 * The CKB in the wallet's other cells (DOBs, other tokens): all of it, less the plain CKB and the CKB held
 * with cWBTC. The three are read separately, so a transaction landing between the reads can make this
 * briefly off; it never goes below zero.
 */
export function otherCellsCkb(total: bigint, plain: bigint, withCwbtc: bigint): bigint {
  const other = total - plain - withCwbtc;
  return other > 0n ? other : 0n;
}
