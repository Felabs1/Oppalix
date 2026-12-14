// What you hold, on your profile page (page/ProfilePage.tsx, D34): cWBTC and CKB in your channels and in
// your JoyID wallet, and what it's all worth in dollars at Binance's prices (D17). The wallet's cWBTC sits
// in cells that also hold CKB, which isn't plain CKB, so that CKB has its own line (D30). So does the CKB in the wallet's other cells,
// DOBs and other tokens, so the CKB lines add up to what JoyID shows (D31). Your node's own CKB, kept for
// its channel reserve, isn't counted: it isn't yours to spend.
import { useChannels } from "../channels/use-channels.ts";
import { amountNumber, roundedAmount, usd } from "../format.ts";
import type { Live, Polled } from "../market/use-market.ts";
import { type Coin, CoinBadge } from "../ui/CoinBadge.tsx";
import ui from "../ui/ui.module.css";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import s from "./holdings.module.css";
import { otherCellsCkb } from "./wallet-capacity.ts";

type Holding = { coin: Coin; where: string; units: bigint };

export function BalancesCard({ account, live }: { account: WalletAccount; live: Polled<Live> }) {
  const channels = useChannels();
  const read = channels.status === "read" ? channels : undefined;
  const wallet = account.status === "read" ? account : undefined;
  const holdings: Holding[] = [
    { coin: "cWBTC", where: "in your channel", units: BigInt(read?.cwbtc?.local_balance ?? 0) },
    { coin: "CKB", where: "in your channel", units: BigInt(read?.ckb?.local_balance ?? 0) },
    { coin: "cWBTC", where: "in JoyID", units: wallet?.cwbtc.units ?? 0n },
    { coin: "CKB", where: "in JoyID", units: wallet?.balance ?? 0n },
    { coin: "CKB", where: "held with your cWBTC in JoyID", units: wallet?.cwbtc.ckb ?? 0n },
    {
      coin: "CKB",
      where: "held in your DOBs and other cells in JoyID",
      units: wallet ? otherCellsCkb(wallet.capacity, wallet.balance, wallet.cwbtc.ckb) : 0n,
    },
  ];
  const price = live.value;
  const worth = (holding: Holding) =>
    price && amountNumber(holding.units) * (holding.coin === "cWBTC" ? price.btcUsd : price.ckbUsd);
  const total = price ? holdings.reduce((sum, holding) => sum + (worth(holding) ?? 0), 0) : undefined;

  return (
    <section className={ui.card} aria-labelledby="balances-title">
      <h2 id="balances-title" className={s.label}>
        Your balances
      </h2>
      <p className={s.total}>{total === undefined ? "…" : usd(total)}</p>
      <ul className={s.holdings}>
        {holdings.map((holding) => {
          const value = worth(holding);
          return (
            <li key={`${holding.coin} ${holding.where}`}>
              <CoinBadge coin={holding.coin} size="sm" />
              <span className={s.holding}>
                {roundedAmount(holding.units, holding.coin === "cWBTC" ? 8 : 2)} {holding.coin} {holding.where}
              </span>
              <span className={s.worth}>{value === undefined ? "" : usd(value)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
