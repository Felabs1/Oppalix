// Amounts and durations written for people: logs and error messages.

import { UNIT } from "./asset.ts";

/** 1000000000n -> "10" ; 10000000n -> "0.1" */
export function formatAmount(units: bigint): string {
  const whole = units / UNIT;
  const fraction = (units % UNIT).toString().padStart(8, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

/** 5_400_000n -> "90 min" */
export function formatMinutes(ms: bigint): string {
  return `${Number(ms) / 60_000} min`;
}
