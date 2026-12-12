import assert from "node:assert/strict";
import { test } from "node:test";
import { ccc } from "@ckb-ccc/connector-react";
import { otherCellsCkb, readWalletCapacity } from "./wallet-capacity.ts";

const lock = (args: string) => ccc.Script.from({ codeHash: `0x${"d2".repeat(32)}`, hashType: "type", args });

test("adds up the capacity of every cell under each of the signer's addresses, by exact lock", async () => {
  const asked: unknown[] = [];
  const byArgs: Record<string, bigint> = { "0x01": 18_048_268_965_975n, "0x02": 100n };
  const signer = {
    getAddressObjs: async () => [{ script: lock("0x01") }, { script: lock("0x02") }],
    client: {
      getCellsCapacity: async (key: { script: ccc.Script }) => {
        asked.push(key);
        return byArgs[key.script.args] ?? 0n;
      },
    },
  } as unknown as Pick<ccc.Signer, "client" | "getAddressObjs">;
  assert.equal(await readWalletCapacity(signer), 18_048_268_966_075n);
  assert.deepEqual(asked, [
    { script: lock("0x01"), scriptType: "lock", scriptSearchMode: "exact" },
    { script: lock("0x02"), scriptType: "lock", scriptSearchMode: "exact" },
  ]);
});

test("the other cells' CKB is the total less the plain CKB and the CKB held with cWBTC", () => {
  // Felix's JoyID lock, 2026-12-12: 180,482.68965975 in all, 17,906.68967529 plain, 369.99998446 with cWBTC.
  assert.equal(otherCellsCkb(18_048_268_965_975n, 1_790_668_967_529n, 36_999_998_446n), 16_220_600_000_000n);
});

test("reads taken a moment apart never make the other cells' CKB negative", () => {
  assert.equal(otherCellsCkb(100n, 120n, 0n), 0n);
});
