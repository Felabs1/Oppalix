// Withdrawing to your JoyID wallet (D30): close your channels with the maker cooperatively, after a confirm
// step that says what comes back and what you give up. Each side goes to the shutdown script saved when the
// channel opened, your JoyID lock (test A, 2026-12-12). Then it follows each close; see ClosingProgress.
// These are the steps without a card around them: the profile page puts them under your channel balances
// (D34), and WithdrawCard.tsx puts them in a card on the trading page. With no open channel, the button
// stays, greyed out, with a line saying why, so the option is always there. It's `disabled`, not
// `aria-disabled` (Modern Web Guidance's accessibility guide): the reason is the text just before it.
import { ccc } from "@ckb-ccc/connector-react";
import type { Channel } from "@nervosnetwork/fiber-js";
import { useState } from "react";
import { MIN_CHANNEL_CKB } from "../channels/ckb-channel.ts";
import { useChannels } from "../channels/use-channels.ts";
import { CoinBadge } from "../ui/CoinBadge.tsx";
import { Waiting } from "../ui/Waiting.tsx";
import { ClosingProgress } from "./ClosingProgress.tsx";
import { type ChannelCoin, canClose, RESERVE, swapInFlight } from "./close-channels.ts";
import type { Withdraw } from "./use-withdraw.ts";
import s from "./withdraw.module.css";

type Open = { coin: ChannelCoin; channel: Channel };

const amount = (units: bigint) => ccc.fixedPointToString(units);

/** What closing one channel sends to your wallet, before its small closing fee. */
function returned({ coin, channel }: Open): string {
  const yours = BigInt(channel.local_balance);
  return coin === "CKB"
    ? `${amount(yours + RESERVE.CKB)} CKB`
    : `${amount(yours)} cWBTC and ${amount(RESERVE.cWBTC)} CKB`;
}

export function WithdrawSteps({ withdraw }: { withdraw: Withdraw }) {
  const channels = useChannels();
  const [confirming, setConfirming] = useState(false);
  const [starting, setStarting] = useState(false);
  const read = channels.status === "read" ? channels : undefined;
  const open: Open[] = [];
  if (read?.ckb) open.push({ coin: "CKB", channel: read.ckb });
  if (read?.cwbtc) open.push({ coin: "cWBTC", channel: read.cwbtc });

  const following = withdraw.active || withdraw.done;
  if (!read && !following && !withdraw.error) return null;

  const closable = open.every(({ channel }) => canClose(channel));
  const swapRunning = open.some(({ channel }) => swapInFlight(channel));
  const confirm = () => {
    setConfirming(false);
    setStarting(true);
    withdraw
      .close(open.map(({ coin, channel }) => ({ id: channel.channel_id, coin })))
      .finally(() => setStarting(false));
  };

  return (
    <>
      {following && <ClosingProgress withdraw={withdraw} />}
      {withdraw.error && <p role="alert">{withdraw.error}</p>}
      {starting && <Waiting>Asking the maker to close your channels…</Waiting>}
      {!following && !starting && open.length === 0 && !withdraw.error && (
        <>
          <p className={s.note}>Nothing to withdraw: you have no open channels.</p>
          <button type="button" disabled>
            Withdraw to my wallet
          </button>
        </>
      )}
      {!withdraw.active && !starting && open.length > 0 && !confirming && (
        <>
          <p>Close your channels with the maker and get what's yours back in your JoyID wallet.</p>
          {!closable && (
            <p className={s.note}>
              {swapRunning
                ? "A swap is still running. You can withdraw once it finishes."
                : "Your channels are still opening. You can withdraw once they're ready."}
            </p>
          )}
          <button type="button" disabled={!closable} onClick={() => setConfirming(true)}>
            Withdraw to my wallet
          </button>
        </>
      )}
      {!withdraw.active && !starting && open.length > 0 && confirming && (
        <>
          <p>Closing your channels sends this to your JoyID wallet:</p>
          <ul className={s.list}>
            {open.map((row) => (
              <li key={row.channel.channel_id}>
                <CoinBadge coin={row.coin} size="sm" />
                <span className={s.what}>{returned(row)}</span>
                <span className={s.note}>from your {row.coin} channel</span>
              </li>
            ))}
          </ul>
          <p className={s.note}>
            The CKB includes each channel's reserve. A small closing fee, paid by the side that closes, comes out of
            yours. The maker has to be online to agree. Your node's own spare CKB isn't in a channel: once both are
            closed, you can send it to your wallet too.
          </p>
          <p className={s.note}>
            To trade again you'd open new channels: {MIN_CHANNEL_CKB.toString()} CKB or more in the CKB channel,{" "}
            {amount(RESERVE.cWBTC)} CKB as the cWBTC channel's reserve, and the four setup steps again.
          </p>
          <div className={s.actions}>
            <button type="button" onClick={confirm}>
              Close channels and withdraw
            </button>
            <button type="button" data-quiet onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </>
  );
}
