// The top of the page: the name, then a pill saying whether the maker is connected right now (the link
// reconnects by itself after a drop, fiber/maker-link.ts, D21), the wallet button (WalletMenu.tsx), and the
// theme button. While the maker is away, a line under it says when the page tries again.
import type { LinkStatus } from "../fiber/maker-link.ts";
import { useMakerLink } from "../fiber/use-maker-link.ts";
import { LogoMark } from "../ui/icons.tsx";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import s from "./header.module.css";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { WalletMenu } from "./WalletMenu.tsx";

const LINK_TEXT: Record<LinkStatus["state"], string> = {
  connected: "Maker connected",
  connecting: "Connecting",
  reconnecting: "Maker away",
};

export function AppHeader({ account }: { account: WalletAccount }) {
  const link = useMakerLink();
  return (
    <header className={s.header}>
      <div className={s.brand}>
        <LogoMark />
        <span className={s.name}>Oppalix</span>
        <span className={s.network}>CKB Testnet</span>
      </div>
      <div className={s.tools}>
        <p className={s.pill}>
          <span className={s.dot} data-state={link.state} aria-hidden="true" />
          <span className={s.pillLabel}>{LINK_TEXT[link.state]}</span>
        </p>
        <WalletMenu account={account} />
        <ThemeToggle />
      </div>
      {link.state === "reconnecting" && (
        <p className={s.away} role="status">
          The maker isn't connected ({link.error}). Trying again at {new Date(link.nextTryAtMs).toLocaleTimeString()}.
        </p>
      )}
    </header>
  );
}
