// The app's top level. fiber-js shares memory between its workers with SharedArrayBuffer,
// which browsers only give to cross-origin isolated pages, and the docs say to check
// crossOriginIsolated before creating a Fiber instance. So the trader screens only show
// where that check passes (D23).
// https://www.fiber.world/docs/build/sdk/wasm-node
import { CkbChannelPanel } from "./channels/CkbChannelPanel.tsx";
import { CwbtcChannelPanel } from "./channels/CwbtcChannelPanel.tsx";
import { NodeStatus } from "./NodeStatus.tsx";
import { NodeTopUp } from "./NodeTopUp.tsx";
import { SwapPanel } from "./trade/SwapPanel.tsx";
import { UseChromeNotice } from "./UseChromeNotice.tsx";
import { WalletProvider } from "./wallet/WalletProvider.tsx";
import { WalletStatus } from "./wallet/WalletStatus.tsx";

export function App() {
  if (!window.crossOriginIsolated) return <UseChromeNotice />;
  return (
    <WalletProvider>
      <main>
        <h1>Oppalix</h1>
        <NodeStatus />
        <WalletStatus />
        <CkbChannelPanel />
        <NodeTopUp />
        <CwbtcChannelPanel />
        <SwapPanel />
      </main>
    </WalletProvider>
  );
}
