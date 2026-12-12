// What Oppalix trades on Testnet, CKB and cWBTC, and how amounts are counted.

import { strip0x } from "./hex.ts";

/** The invoice currency on Testnet (the docs: Fibt; Mainnet is Fibb). */
export const TESTNET_CURRENCY = "Fibt";

/** Both CKB (counted in shannons) and cWBTC use 8 decimals. */
export const UNIT = 100_000_000n;

/** A CKB script, as the RPC takes it in JSON. */
export type Script = { code_hash: string; hash_type: "type" | "data" | "data1" | "data2"; args: string };

/** Testnet cWBTC, from https://www.fiber.world/docs/quick-start/transfer-stablecoin */
export const CWBTC: Script = {
  code_hash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
  hash_type: "type",
  args: "0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000",
};

const HASH_TYPES = { data: 0, type: 1, data1: 2, data2: 4 } as const;

/** 4-byte little-endian, as hex. */
function u32(n: number): string {
  return [0, 8, 16, 24].map((shift) => ((n >>> shift) & 0xff).toString(16).padStart(2, "0")).join("");
}

/**
 * Encodes a script the way parse_invoice reports an invoice's udt_script:
 * CKB's molecule "table" format. Layout, with all integers 4-byte little-endian:
 *   total size | offset of code_hash | offset of hash_type | offset of args
 *   | code_hash (32 bytes) | hash_type (1 byte) | args length | args
 * Written with strings, not Node's Buffer, because the browser app checks invoices too.
 */
export function encodeScript(script: Script): string {
  const codeHash = strip0x(script.code_hash).toLowerCase();
  const args = strip0x(script.args).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(codeHash)) throw new RangeError("code_hash must be 32 bytes");
  if (!/^([0-9a-f]{2})*$/.test(args)) throw new RangeError("args must be whole bytes of hex");
  const header = 16; // the size field plus three offsets
  const argsBytes = args.length / 2;
  const total = header + 32 + 1 + 4 + argsBytes;
  const hashType = HASH_TYPES[script.hash_type].toString(16).padStart(2, "0");
  return `0x${u32(total)}${u32(header)}${u32(header + 32)}${u32(header + 33)}${codeHash}${hashType}${u32(argsBytes)}${args}`;
}
