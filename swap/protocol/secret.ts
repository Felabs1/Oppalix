// The swap's secret P and its hash H = sha256(P): making them (step 1) and checking the secret the
// maker learns (step 8, the docs' "Preimage Verification": https://www.fiber.world/docs/res/cross-chain-htlc).
// Kept apart from checks.ts because it uses Node's crypto module, which the browser app can't load.

import { createHash, randomBytes } from "node:crypto";
import { sameHex, strip0x } from "../units/hex.ts";

/** SHA-256 of a 0x-prefixed hex string, returned as 0x-prefixed hex. */
export function sha256Hex(hex: string): string {
  return `0x${createHash("sha256")
    .update(Buffer.from(strip0x(hex), "hex"))
    .digest("hex")}`;
}

/** A fresh 32-byte secret P and its hash H = sha256(P). */
export function newSecret(): { preimage: string; paymentHash: string } {
  const preimage = `0x${randomBytes(32).toString("hex")}`;
  return { preimage, paymentHash: sha256Hex(preimage) };
}

/** Step 8: the secret we learned must really unlock our hash (the docs' "Preimage Verification"). */
export function checkPreimage(preimage: string | null | undefined, paymentHash: string): string[] {
  if (!preimage) return ["the payment succeeded but returned no preimage"];
  if (!/^0x[0-9a-fA-F]{64}$/.test(preimage)) return [`preimage isn't 32 bytes of hex: ${preimage}`];
  if (!sameHex(sha256Hex(preimage), paymentHash)) return ["sha256(preimage) doesn't match the payment hash"];
  return [];
}
