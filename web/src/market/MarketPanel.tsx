// The left column's market: the pair, cWBTC's price in CKB with its 24h change, high and low, each coin's
// dollar price, and the chart. All of it is Binance's price before the maker's 1% spread (D17); what a
// swap really pays is in the trade card's quote.
import { useState } from "react";
import { SPREAD_BPS } from "../../../swap/pricing/quote.ts";
import { usd, wholeNumber } from "../format.ts";
import { PairBadge } from "../ui/CoinBadge.tsx";
import ui from "../ui/ui.module.css";
import { Waiting } from "../ui/Waiting.tsx";
import s from "./market.module.css";
import { dayStats } from "./market-math.ts";
import { PriceChart } from "./PriceChart.tsx";
import { type Live, type Polled, RANGES, type Range, useHistory } from "./use-market.ts";

export function MarketPanel({ live }: { live: Polled<Live> }) {
  const [range, setRange] = useState<Range>("24h");
  const day = useHistory("24h");
  const other = useHistory(range === "24h" ? undefined : range);
  const chart = range === "24h" ? day : other;
  const price = live.value;
  const stats = price && day.value ? dayStats(day.value, price.ckbPerBtc) : undefined;

  return (
    <section className={s.market} aria-labelledby="pair-title">
      <div className={s.pairRow}>
        <PairBadge size="lg" />
        <div className={s.pairText}>
          <h1 id="pair-title" className={s.pairName}>
            cWBTC/CKB
          </h1>
          <p className={s.pairNote}>Wrapped Bitcoin on CKB, priced in CKB</p>
        </div>
      </div>

      <div className={s.priceRow}>
        <div className={s.priceBlock}>
          <div className={s.priceLine}>
            <p className={s.price}>
              {price ? wholeNumber(price.ckbPerBtc) : "…"} <span className={s.priceUnit}>CKB</span>
            </p>
            {stats && (
              <span className={ui.chip} data-tone={stats.changePct >= 0 ? "up" : "down"}>
                <span aria-hidden="true">{stats.changePct >= 0 ? "▲" : "▼"}</span>
                {Math.abs(stats.changePct).toFixed(2)}% in 24h
              </span>
            )}
          </div>
          <dl className={s.stats}>
            <Stat label="24h high" value={stats && `${wholeNumber(stats.high)} CKB`} />
            <Stat label="24h low" value={stats && `${wholeNumber(stats.low)} CKB`} />
            <Stat label="BTC" value={price && usd(price.btcUsd)} />
            <Stat label="CKB" value={price && usd(price.ckbUsd)} />
          </dl>
        </div>
        <fieldset className={s.ranges} aria-label="Chart range">
          {RANGES.map((option) => (
            <button key={option} type="button" aria-pressed={option === range} onClick={() => setRange(option)}>
              {option}
            </button>
          ))}
        </fieldset>
      </div>

      {chart.value && chart.value.length > 1 ? (
        <PriceChart points={chart.value} range={range} />
      ) : (
        <div className={s.chartEmpty}>
          {chart.error ? (
            <p role="alert">Couldn't load the chart. {chart.error}</p>
          ) : (
            <Waiting>Loading the chart…</Waiting>
          )}
        </div>
      )}
      {live.error && <p role="alert">Couldn't read the live price. {live.error}</p>}
      <p className={s.source}>
        Binance's prices, before the maker's {Number(SPREAD_BPS) / 100}% spread. The price updates every 10 seconds.
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | undefined }) {
  return (
    <div className={s.stat}>
      <dt>{label}</dt>
      <dd>{value ?? "…"}</dd>
    </div>
  );
}
