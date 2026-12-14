// The app's top level. fiber-js shares memory between its workers with SharedArrayBuffer, which browsers
// only give to cross-origin isolated pages, and the docs say to check crossOriginIsolated before creating
// a Fiber instance, so the trader screens only show where that check passes (D23).
// https://www.fiber.world/docs/build/sdk/wasm-node
// The layout is Felix's Trading App design: the market on the left, the trade card on the right. Until setup
// is done, the setup card takes the trade card's place; after that, setup folds into one line. While a
// withdrawal is closing the channels, its progress takes that place (D30). Your balances and withdrawing
// are on your profile page (#profile), opened from the wallet menu (D34).
import { ccc } from "@ckb-ccc/connector-react";
import { isReady, useChannels } from "./channels/use-channels.ts";
import { ChannelsTable } from "./holdings/ChannelsTable.tsx";
import { MarketPanel } from "./market/MarketPanel.tsx";
import { useLivePrice } from "./market/use-market.ts";
import { AppHeader } from "./page/AppHeader.tsx";
import { NodeFooter } from "./page/NodeFooter.tsx";
import { ProfilePage } from "./page/ProfilePage.tsx";
import s from "./page/page.module.css";
import { useView } from "./page/use-view.ts";
import { SetupSteps } from "./setup/SetupSteps.tsx";
import { TradeCard } from "./trade/TradeCard.tsx";
import { UseChromeNotice } from "./UseChromeNotice.tsx";
import { useWalletAccount } from "./wallet/use-wallet-account.ts";
import { WalletProvider } from "./wallet/WalletProvider.tsx";
import { useWithdraw } from "./withdraw/use-withdraw.ts";
import { WithdrawCard } from "./withdraw/WithdrawCard.tsx";

export function App() {
  if (!window.crossOriginIsolated) return <UseChromeNotice />;
  return (
    <WalletProvider>
      <Page />
    </WalletProvider>
  );
}

function Page() {
  const signer = ccc.useSigner();
  const account = useWalletAccount();
  const live = useLivePrice();
  const channels = useChannels();
  const withdraw = useWithdraw();
  const view = useView();
  const read = channels.status === "read" ? channels : undefined;
  const ready = signer !== undefined && isReady(read?.ckb) && isReady(read?.cwbtc);
  const noChannels = read && !read.ckb && !read.cwbtc && read.closing.length === 0 && !withdraw.active;

  return (
    <div className={s.page}>
      <div className={s.frame}>
        <AppHeader account={account} />
        {view === "profile" ? (
          <ProfilePage
            account={account}
            live={live}
            withdraw={withdraw}
            connected={signer !== undefined}
            noChannels={noChannels === true}
          />
        ) : (
          <main className={s.columns}>
            <div className={s.column}>
              <MarketPanel live={live} />
              <ChannelsTable />
            </div>
            <div className={s.side}>
              {withdraw.active ? <WithdrawCard withdraw={withdraw} /> : ready ? <TradeCard /> : <SetupSteps />}
              {ready && <SetupSteps />}
            </div>
          </main>
        )}
        <NodeFooter />
      </div>
      {ready && view === "trade" && (
        <a className={s.jump} href="#trade">
          Buy or sell
        </a>
      )}
    </div>
  );
}
