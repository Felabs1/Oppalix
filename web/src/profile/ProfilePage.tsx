// Your profile (Felix, 2026-12-14; D34), opened from the wallet menu's "Your profile" button. The top shows
// your wallet's address and what you hold in all. Then two groups: what's in your channels, which you trade
// with, with "Withdraw to my wallet" right under it; and what's in your JoyID wallet, where a withdrawal
// lands. Once no channel is open, "Your node's CKB" (D30) sits under the channels. Trading stays on the main
// page, where a withdrawal's progress also takes the trade card's place while it runs.
import { useChannels } from "../channels/use-channels.ts";
import { channelHoldings, type Holding, totalWorth, walletHoldings } from "../holdings/balances.ts";
import type { Live, Polled } from "../market/use-market.ts";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import { NodeSweep } from "../withdraw/NodeSweep.tsx";
import type { Withdraw } from "../withdraw/use-withdraw.ts";
import { WithdrawSteps } from "../withdraw/WithdrawSteps.tsx";
import { HoldingGroup } from "./HoldingGroup.tsx";
import { ProfileTop } from "./ProfileTop.tsx";
import s from "./profile.module.css";

type Props = { account: WalletAccount; live: Polled<Live>; withdraw: Withdraw; noChannels: boolean };

export function ProfilePage({ account, live, withdraw, noChannels }: Props) {
  const channels = useChannels();
  const prices = live.value;
  const inChannels: Holding[] | string =
    channels.status === "read"
      ? channelHoldings(channels)
      : channels.status === "failed"
        ? `Couldn't read your channels: ${channels.error}`
        : "Reading your channels…";
  const inWallet: Holding[] | string =
    account.status === "read"
      ? walletHoldings(account)
      : account.status === "failed"
        ? `Couldn't read your wallet: ${account.error}`
        : "Reading your wallet…";
  const total =
    prices && typeof inChannels !== "string" && typeof inWallet !== "string"
      ? totalWorth([...inChannels, ...inWallet], prices)
      : undefined;

  return (
    <main id="profile" className={s.profile} aria-labelledby="profile-title">
      <ProfileTop address={account.status === "read" ? account.address : undefined} total={total} />
      {account.status === "none" ? (
        <p className={s.note}>Connect your wallet to see your balances.</p>
      ) : (
        <div className={s.groups}>
          <div className={s.column}>
            <HoldingGroup
              title="In your channels"
              holdings={inChannels}
              reading={channels.status === "checking"}
              prices={prices}
            >
              <div className={s.action}>
                <WithdrawSteps withdraw={withdraw} />
              </div>
            </HoldingGroup>
            {noChannels && <NodeSweep />}
          </div>
          <HoldingGroup
            title="In your JoyID wallet"
            holdings={inWallet}
            reading={account.status === "reading"}
            prices={prices}
          />
        </div>
      )}
    </main>
  );
}
