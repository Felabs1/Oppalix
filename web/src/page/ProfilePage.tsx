// Your profile (Felix, 2026-12-14): your balances and withdrawing to your wallet, opened from the wallet
// menu's "Your profile" button. Trading stays on the main page. While a withdrawal is closing the channels,
// its progress shows here, and in the trade card's place on the main page (D30).
import { BalancesCard } from "../holdings/BalancesCard.tsx";
import type { Live, Polled } from "../market/use-market.ts";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import { NodeSweep } from "../withdraw/NodeSweep.tsx";
import type { Withdraw } from "../withdraw/use-withdraw.ts";
import { WithdrawCard } from "../withdraw/WithdrawCard.tsx";
import s from "./page.module.css";

type Props = {
  account: WalletAccount;
  live: Polled<Live>;
  withdraw: Withdraw;
  connected: boolean;
  noChannels: boolean;
};

export function ProfilePage({ account, live, withdraw, connected, noChannels }: Props) {
  return (
    <main id="profile" className={s.profile} aria-labelledby="profile-title">
      <a className={s.back} href="#top">
        Back to trading
      </a>
      <h1 id="profile-title">Your profile</h1>
      {connected ? (
        <>
          <BalancesCard account={account} live={live} />
          <WithdrawCard withdraw={withdraw} />
          {noChannels && <NodeSweep />}
        </>
      ) : (
        <p className={s.empty}>Connect your wallet to see your balances.</p>
      )}
    </main>
  );
}
