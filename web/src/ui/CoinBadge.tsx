// A coin's round badge: cWBTC dark with ₿, CKB light with its ticker, as the design's two coins.
// Decorative, since the coin's name is always written next to it.
import s from "./ui.module.css";

export type Coin = "CKB" | "cWBTC";

export function CoinBadge({ coin, size }: { coin: Coin; size: "lg" | "md" | "sm" }) {
  return (
    <span className={`${s.badge} ${s[size]}`} data-coin={coin} aria-hidden="true">
      {coin === "cWBTC" ? "₿" : "CKB"}
    </span>
  );
}

/** Both coins, overlapping: the pair. */
export function PairBadge({ size }: { size: "lg" | "md" }) {
  return (
    <span className={s.pair}>
      <CoinBadge coin="cWBTC" size={size} />
      <CoinBadge coin="CKB" size={size} />
    </span>
  );
}
