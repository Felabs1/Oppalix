// The numbers behind the market column: the 24h change, high and low, and where the chart's line, grid
// and labels go. Plain functions on numbers, so they're tested in Node. Positions are percentages of the
// plot (0 at the top or left, 100 at the bottom or right), so the chart stretches to any width.

export type Point = { atMs: number; value: number };
export type DayStats = { changePct: number; high: number; low: number };
export type YScale = { lo: number; hi: number; ticks: number[] };

/** The change from the first point to `live`, and the highest and lowest closes. */
export function dayStats(day: Point[], live: number): DayStats | undefined {
  const first = day[0];
  if (first === undefined) return undefined;
  const values = [...day.map((point) => point.value), live];
  return { changePct: ((live - first.value) / first.value) * 100, high: Math.max(...values), low: Math.min(...values) };
}

/** 1, 2, 2.5 or 5 times a power of ten: the round step closest above `raw`. */
export function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / power;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
  return nice * power;
}

/** A little room above and below the line, and round values for the grid inside it. */
export function yScale(values: number[]): YScale {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = max > min ? (max - min) * 0.08 : Math.abs(max) * 0.001 || 1;
  const lo = min - pad;
  const hi = max + pad;
  const step = niceStep((hi - lo) / 4);
  const ticks: number[] = [];
  for (let tick = Math.ceil(lo / step) * step; tick <= hi; tick += step) ticks.push(Number(tick.toPrecision(12)));
  return { lo, hi, ticks };
}

/** How far down the plot a value sits. */
export const yOf = (value: number, scale: YScale): number => ((scale.hi - value) / (scale.hi - scale.lo)) * 100;

/** How far across the plot the i-th of n points sits. */
export const xOf = (index: number, count: number): number => (count > 1 ? (index / (count - 1)) * 100 : 100);

/** The line through every point, and the same line closed along the bottom for the shaded area. */
export function chartPaths(values: number[], scale: YScale): { line: string; area: string } {
  const line = values
    .map((value, i) => `${i === 0 ? "M" : "L"}${xOf(i, values.length).toFixed(2)} ${yOf(value, scale).toFixed(2)}`)
    .join(" ");
  return { line, area: `${line} L100 100 L0 100 Z` };
}

/** Which points get a time label under the chart: `count` of them, evenly spread, first and last included. */
export function labelIndexes(points: number, count = 5): number[] {
  if (points <= count) return Array.from({ length: points }, (_, i) => i);
  return Array.from({ length: count }, (_, i) => Math.round((i * (points - 1)) / (count - 1)));
}

/** The point nearest a spot `fraction` of the way across the plot. */
export const nearestIndex = (fraction: number, count: number): number =>
  Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
