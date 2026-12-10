// Hex as the Fiber RPC writes it: numbers and bytes are 0x-prefixed hex strings.
// Amounts can exceed 2^53, so numbers are bigint, never number.

/** 1000n -> "0x3e8" */
export function toHex(n: bigint): string {
  if (n < 0n) throw new RangeError(`negative value: ${n}`);
  return `0x${n.toString(16)}`;
}

/** "0x3e8" -> 1000n. Rejects anything that isn't 0x-prefixed hex. */
export function fromHex(s: string): bigint {
  if (!/^0x[0-9a-fA-F]+$/.test(s)) throw new RangeError(`not a 0x hex number: ${JSON.stringify(s)}`);
  return BigInt(s);
}

/** "0xabcd" -> "abcd" */
export function strip0x(hex: string): string {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

/** Whether two hex strings hold the same bytes, ignoring case and the 0x prefix. */
export function sameHex(a: string, b: string): boolean {
  return strip0x(a).toLowerCase() === strip0x(b).toLowerCase();
}
