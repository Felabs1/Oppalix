// The landing page's live market (D38): the price, 24h change and chart the app's market column shows,
// from the swap service's price routes (Binance's prices, D17), so a visitor sees the exchange working.
import { SPREAD_BPS } from "../../../swap/pricing/quote.ts";
import { wholeNumber } from "../format.ts";
import { dayStats } from "../market/market-math.ts";
import { PriceChart } from "../market/PriceChart.tsx";
import { useHistory, useLivePrice } from "../market/use-market.ts";
import h from "../page/header.module.css";
import { PairBadge } from "../ui/CoinBadge.tsx";
import ui from "../ui/ui.module.css";
import { Waiting } from "../ui/Waiting.tsx";
import s from "./cards.module.css";

export function LiveMarket() {
  const live = useLivePrice();
  const day = useHistory("24h");
  const price = live.value;
  const stats = price && day.value ? dayStats(day.value, price.ckbPerBtc) : undefined;
  const isLive = price !== undefined && live.error === undefined;

  return (
    <section className={s.card} aria-labelledby="market-title">
      <div className={s.marketTop}>
        <PairBadge size="md" />
        <h2 id="market-title" className={s.pair}>
          cWBTC/CKB
        </h2>
        <span className={s.live}>
          <span className={h.dot} data-state={isLive ? "connected" : "connecting"} aria-hidden="true" />
          {isLive ? "Live" : "Loading"}
        </span>
      </div>

      <div className={s.priceLine}>
        <p className={s.price}>
          {price ? wholeNumber(price.ckbPerBtc) : "…"} <span>CKB</span>
        </p>
        {stats && (
          <span className={ui.chip} data-tone={stats.changePct >= 0 ? "up" : "down"}>
            <span aria-hidden="true">{stats.changePct >= 0 ? "▲" : "▼"}</span>
            {Math.abs(stats.changePct).toFixed(2)}% in 24h
          </span>
        )}
      </div>

      {day.value && day.value.length > 1 ? (
        <PriceChart points={day.value} range="24h" />
      ) : (
        <div className={s.chartEmpty}>
          {day.error ? <p role="alert">Couldn't load the chart. {day.error}</p> : <Waiting>Loading the chart…</Waiting>}
        </div>
      )}
      {live.error && <p role="alert">Couldn't read the live price. {live.error}</p>}
      <p className={s.source}>
        What 1 cWBTC costs in CKB right now: Binance's prices, before the maker's {Number(SPREAD_BPS) / 100}% spread. It
        updates every 10 seconds.
      </p>
    </section>
  );
}
