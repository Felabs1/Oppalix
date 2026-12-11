import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTxStatus } from "./funding-status.ts";

// Real status-only (verbosity 1) responses from testnet.ckbapp.dev, 2026-12-11, cut to the fields we read.
const REASON =
  '{"type":"Resolve","description":"Resolve failed Unknown(OutPoint(0x4a596d31dc35e88fb1591debbf680b04a44b4a434e3a94453c21ea8950ffb4d901000000))"}';
const rejected = {
  jsonrpc: "2.0",
  result: { transaction: null, tx_status: { block_hash: null, reason: REASON, status: "rejected" } },
  id: 1,
};
const committed = {
  jsonrpc: "2.0",
  result: { transaction: null, tx_status: { block_number: "0x114eeb1", reason: null, status: "committed" } },
  id: 1,
};

test("a rejected transaction is reported with CKB's reason", () => {
  assert.deepEqual(parseTxStatus(rejected), { status: "rejected", reason: REASON });
});

test("a committed transaction has no reason", () => {
  assert.deepEqual(parseTxStatus(committed), { status: "committed" });
});

test("a null result means CKB doesn't know the transaction", () => {
  assert.deepEqual(parseTxStatus({ jsonrpc: "2.0", result: null, id: 1 }), { status: "unknown" });
});

test("an RPC error is thrown with CKB's message", () => {
  const error = { jsonrpc: "2.0", error: { code: -32602, message: "Invalid parameter for `tx_hash`" }, id: 1 };
  assert.throws(() => parseTxStatus(error), /CKB returned an error: Invalid parameter/);
});

test("an unexpected status or shape is refused", () => {
  assert.throws(() => parseTxStatus({ result: { tx_status: { status: "lost" } } }), /unexpected transaction status/);
  assert.throws(() => parseTxStatus("nope"), /unexpected response/);
});
