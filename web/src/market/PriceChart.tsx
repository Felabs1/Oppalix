// The price chart: CKB per BTC over the chosen range, as a line over a shaded area, with the grid's values
// on the left and times underneath. Pointing at it shows that moment's price; otherwise the latest shows.
import { useId, useState } from "react";
import { compactNumber, wholeNumber } from "../format.ts";
import s from "./chart.module.css";
import { chartPaths, labelIndexes, nearestIndex, type Point, xOf, yOf, yScale } from "./market-math.ts";
import type { Range } from "./use-market.ts";

const AXIS_TIME: Record<Range, Intl.DateTimeFormatOptions> = {
  "1h": { hour: "numeric", minute: "2-digit" },
  "24h": { hour: "numeric", minute: "2-digit" },
  "1w": { weekday: "short" },
  "1m": { month: "short", day: "numeric" },
  "1y": { month: "short", year: "2-digit" },
};
const TIP_TIME: Record<Range, Intl.DateTimeFormatOptions> = {
  "1h": { hour: "numeric", minute: "2-digit" },
  "24h": { hour: "numeric", minute: "2-digit" },
  "1w": { weekday: "short", hour: "numeric", minute: "2-digit" },
  "1m": { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  "1y": { month: "short", day: "numeric", year: "numeric" },
};
const RANGE_WORDS: Record<Range, string> = {
  "1h": "the last hour",
  "24h": "the last 24 hours",
  "1w": "the last week",
  "1m": "the last month",
  "1y": "the last year",
};

const timeOf = (atMs: number, options: Intl.DateTimeFormatOptions) => new Date(atMs).toLocaleString("en", options);

export function PriceChart({ points, range }: { points: Point[]; range: Range }) {
  const gradient = useId();
  const [hovered, setHovered] = useState<number>();
  const values = points.map((point) => point.value);
  const scale = yScale(values);
  const { line, area } = chartPaths(values, scale);
  const index = hovered !== undefined && hovered < points.length ? hovered : points.length - 1;
  const shown = points[index];
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? 0;

  return (
    <figure className={s.chart}>
      <div className={s.chartBody}>
        <div className={s.axis} aria-hidden="true">
          {scale.ticks.map((tick) => (
            <span key={tick} style={{ top: `${yOf(tick, scale)}%` }}>
              {compactNumber(tick)}
            </span>
          ))}
        </div>
        <div
          className={s.plot}
          role="img"
          aria-label={`cWBTC price in CKB over ${RANGE_WORDS[range]}, from about ${wholeNumber(first)} to ${wholeNumber(last)} CKB`}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setHovered(nearestIndex((event.clientX - box.left) / box.width, points.length));
          }}
          onPointerLeave={() => setHovered(undefined)}
        >
          <svg className={s.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--ink)" stopOpacity="0.16" />
                <stop offset="1" stopColor="var(--ink)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {scale.ticks.map((tick) => (
              <line key={tick} className={s.grid} x1="0" x2="100" y1={yOf(tick, scale)} y2={yOf(tick, scale)} />
            ))}
            <path d={area} fill={`url(#${gradient})`} />
            <path d={line} className={s.line} />
          </svg>
          {shown && (
            <>
              <span
                className={s.cursor}
                style={{ left: `${xOf(index, points.length)}%`, top: `${yOf(shown.value, scale)}%` }}
              />
              <span
                className={s.dot}
                style={{ left: `${xOf(index, points.length)}%`, top: `${yOf(shown.value, scale)}%` }}
              />
              <div
                className={s.tip}
                data-side={index > points.length / 2 ? "left" : "right"}
                style={{ left: `${xOf(index, points.length)}%`, top: `${yOf(shown.value, scale)}%` }}
              >
                <span className={s.tipPrice}>{wholeNumber(shown.value)} CKB</span>
                <span className={s.tipTime}>{timeOf(shown.atMs, TIP_TIME[range])}</span>
              </div>
            </>
          )}
        </div>
      </div>
      <div className={s.times} aria-hidden="true">
        {labelIndexes(points.length).map((i) => (
          <span key={i}>{timeOf(points[i]?.atMs ?? 0, AXIS_TIME[range])}</span>
        ))}
      </div>
    </figure>
  );
}
