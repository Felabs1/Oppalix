// Percentiles for the P0-7 measurements (D19), by the nearest-rank method: the
// value at rank ceil(p/100 × n) in sorted order. The median is p50, so for an
// even count it's the lower of the two middle values, never an average.

/** The p-th percentile of `values` (p a whole number from 1 to 100), by nearest rank. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) throw new Error("no values to take a percentile of");
  if (!Number.isInteger(p) || p < 1 || p > 100) throw new Error(`percentile must be 1 to 100, not ${p}`);
  const sorted = [...values].sort((a, b) => a - b);
  // Whole-number arithmetic: (p × n) / 100 avoids 0.95 × n rounding errors.
  return sorted[Math.ceil((p * sorted.length) / 100) - 1];
}
