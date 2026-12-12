import assert from "node:assert/strict";
import { test } from "node:test";
import { ccc } from "@ckb-ccc/connector-react";
import { CWBTC_TYPE } from "../channels/cwbtc-channel.ts";
import { cwbtcCells, readWalletCwbtc } from "./wallet-cwbtc.ts";

const LOCK = ccc.Script.from({ codeHash: `0x${"d2".repeat(32)}`, hashType: "type", args: "0x0001ebf9" });
const CKB = 100_000_000n;

const cell = (index: number, type: ccc.ScriptLike | undefined, units: bigint, capacity: bigint) =>
  ccc.Cell.from({
    outPoint: { txHash: `0x${"ab".repeat(32)}`, index },
    cellOutput: { capacity, lock: LOCK, ...(type ? { type } : {}) },
    outputData: ccc.numLeToBytes(units, 16),
  });

function signerWith(cells: ccc.Cell[], asked: unknown[] = []) {
  return {
    async *findCells(filter: unknown, withData?: boolean | null) {
      asked.push({ filter, withData });
      yield* cells;
    },
  } as Pick<ccc.Signer, "findCells">;
}

test("sums the units and the CKB of every cWBTC cell, asking for cWBTC's type with the cells' data", async () => {
  const asked: unknown[] = [];
  const cells = [cell(0, CWBTC_TYPE, 50n, 18_499_999_223n), cell(1, CWBTC_TYPE, 100n, 18_499_999_223n)];
  assert.deepEqual(await readWalletCwbtc(signerWith(cells, asked)), { units: 150n, ckb: 36_999_998_446n });
  assert.deepEqual(asked, [{ filter: { script: CWBTC_TYPE }, withData: true }]);
});

test("skips a cell whose type only starts with cWBTC's, as the search's prefix match can return", async () => {
  const longer = ccc.Script.from({ ...CWBTC_TYPE, args: `${CWBTC_TYPE.args}01` });
  const cells = [cell(0, CWBTC_TYPE, 100n, 185n * CKB), cell(1, longer, 999n, 200n * CKB)];
  assert.deepEqual(await readWalletCwbtc(signerWith(cells)), { units: 100n, ckb: 185n * CKB });
});

test("a wallet with no cWBTC reads as zero", async () => {
  assert.deepEqual(await readWalletCwbtc(signerWith([])), { units: 0n, ckb: 0n });
});

test("the cell finder, which the node transfer takes its token inputs from, yields only exact cWBTC cells", async () => {
  const longer = ccc.Script.from({ ...CWBTC_TYPE, args: `${CWBTC_TYPE.args}01` });
  const cells = [
    cell(0, CWBTC_TYPE, 100n, 185n * CKB),
    cell(1, longer, 999n, 200n * CKB),
    cell(2, undefined, 0n, 61n * CKB),
  ];
  const found: number[] = [];
  for await (const each of cwbtcCells(signerWith(cells))) found.push(Number(each.outPoint.index));
  assert.deepEqual(found, [0]);
});
