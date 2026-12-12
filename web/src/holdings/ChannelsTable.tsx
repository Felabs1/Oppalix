// Your two channels with the maker, in the left column under the chart: each one's two sides, a bar
// splitting them, and whether it's ready. The bar slides when a swap moves value from one side to the other.
import { ccc } from "@ckb-ccc/connector-react";
import type { Channel } from "@nervosnetwork/fiber-js";
import { isReady, useChannels } from "../channels/use-channels.ts";
import { type Coin, CoinBadge } from "../ui/CoinBadge.tsx";
import ui from "../ui/ui.module.css";
import s from "./holdings.module.css";

export function ChannelsTable() {
  const channels = useChannels();
  if (channels.status !== "read" || (!channels.ckb && !channels.cwbtc)) return null;
  return (
    <section className={s.section} aria-labelledby="channels-title">
      <div className={s.head}>
        <h2 id="channels-title" className={s.title}>
          Your channels
        </h2>
        <p className={s.note}>Your side is yours. The maker can't move it without you.</p>
      </div>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Channel</th>
              <th scope="col">Your side</th>
              <th scope="col">Maker's side</th>
              <th scope="col">Split</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {channels.ckb && <Row channel={channels.ckb} coin="CKB" />}
            {channels.cwbtc && <Row channel={channels.cwbtc} coin="cWBTC" />}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Row({ channel, coin }: { channel: Channel; coin: Coin }) {
  // Seen from this page's node: local is the trader's side, remote the maker's.
  const yours = BigInt(channel.local_balance);
  const maker = BigInt(channel.remote_balance);
  const total = yours + maker;
  const share = total === 0n ? 0 : Number((yours * 10_000n) / total) / 100;
  const amount = (units: bigint) => `${ccc.fixedPointToString(units)} ${coin}`;
  const ready = isReady(channel);
  return (
    <tr>
      <th scope="row">
        <span className={s.coin}>
          <CoinBadge coin={coin} size="sm" />
          {coin}
        </span>
      </th>
      <td>{amount(yours)}</td>
      <td>{amount(maker)}</td>
      <td>
        <div className={s.bar} role="img" aria-label={`You hold ${share}% of this channel`}>
          <div className={s.yours} style={{ inlineSize: `${share}%` }} />
        </div>
      </td>
      <td>
        <span className={ui.chip} data-tone={ready ? "up" : undefined}>
          {ready ? "Ready" : `Opening (${channel.state.state_name})`}
        </span>
      </td>
    </tr>
  );
}
