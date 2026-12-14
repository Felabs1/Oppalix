// One group of your balances on the profile page: its title and what it's worth, then a line per coin.
// Until the group is read, or if reading it failed, a short note stands in for the lines. Anything that
// acts on the group, like withdrawing from your channels, goes under the lines.
import { type ReactNode, useId } from "react";
import { roundedAmount, usd } from "../format.ts";
import { type Holding, totalWorth, worth } from "../holdings/balances.ts";
import type { Live } from "../market/use-market.ts";
import { CoinBadge } from "../ui/CoinBadge.tsx";
import ui from "../ui/ui.module.css";
import s from "./profile.module.css";

type Props = { title: string; holdings: Holding[] | string; prices?: Live; children?: ReactNode };

export function HoldingGroup({ title, holdings, prices, children }: Props) {
  const titleId = useId();
  const total = prices && typeof holdings !== "string" ? usd(totalWorth(holdings, prices)) : "…";
  return (
    <section className={ui.card} aria-labelledby={titleId}>
      <div className={s.head}>
        <h2 id={titleId} className={s.title}>
          {title}
        </h2>
        <p className={s.subtotal}>{total}</p>
      </div>
      {typeof holdings === "string" ? (
        <p className={s.note}>{holdings}</p>
      ) : (
        <ul className={s.rows}>
          {holdings.map((holding) => (
            <li key={`${holding.coin} ${holding.where ?? ""}`}>
              <CoinBadge coin={holding.coin} size="sm" />
              <span className={s.amount}>
                {roundedAmount(holding.units, holding.coin === "cWBTC" ? 8 : 2)} {holding.coin}
                {holding.where && ` ${holding.where}`}
              </span>
              <span className={s.worth}>{prices ? usd(worth(holding, prices)) : ""}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}
