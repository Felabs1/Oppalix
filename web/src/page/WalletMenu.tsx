// The wallet button in the header, as in Felix's design ("● Connected ckt1…x8f ⌄"). With no wallet it reads
// "Connect wallet" and opens CCC's connector, which offers JoyID only (WalletProvider.tsx). Once connected it
// opens a menu: the wallet, the full address with a Copy button, its CKB, a button to your profile page
// (ProfilePage.tsx: your balances and withdrawing, D34), and Disconnect.
// The docs' ConnectWallet example uses useCcc()'s `open` and `wallet`
// (https://docs.nervos.org/docs/integrate-wallets/ccc-wallet). `disconnect` isn't in the docs; it's in
// @ckb-ccc/connector-react 2.3.1's types (dist/hooks/useCcc.d.ts). The menu is an HTML popover, so Escape or
// a click outside closes it.
import { ccc } from "@ckb-ccc/connector-react";
import { useId, useRef, useState } from "react";
import { roundedAmount, shortId } from "../format.ts";
import { messageOf } from "../message-of.ts";
import { ChevronDownIcon } from "../ui/icons.tsx";
import type { WalletAccount } from "../wallet/use-wallet-account.ts";
import h from "./header.module.css";
import { PROFILE_HASH } from "./use-view.ts";
import w from "./wallet.module.css";

const NOT_READ = { reading: "Reading wallet…", failed: "Wallet unreadable" };

export function WalletMenu({ account }: { account: WalletAccount }) {
  const { open, disconnect, wallet } = ccc.useCcc();
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<string>();

  if (account.status === "none") {
    return (
      <button type="button" className={w.connect} onClick={open}>
        Connect wallet
      </button>
    );
  }

  const read = account.status === "read" ? account : undefined;
  const copy = (address: string) =>
    navigator.clipboard.writeText(address).then(
      () => setCopied("Address copied."),
      (error: unknown) => setCopied(`Couldn't copy the address: ${messageOf(error)}`),
    );
  const leave = () => {
    menu.current?.hidePopover();
    disconnect();
  };

  return (
    <>
      <button type="button" className={`${h.pill} ${w.button}`} popoverTarget={menuId}>
        <span className={h.dot} data-state={read ? "connected" : "connecting"} aria-hidden="true" />
        {account.status === "read" ? (
          <>
            <span className={h.pillLabel}>Connected</span>
            <span>{shortId(account.address)}</span>
          </>
        ) : (
          <span>{NOT_READ[account.status]}</span>
        )}
        <ChevronDownIcon />
      </button>
      <div id={menuId} ref={menu} popover="auto" className={w.menu} onToggle={() => setCopied(undefined)}>
        <p className={w.wallet}>
          {wallet && <img src={wallet.icon} alt="" width={28} height={28} />}
          {wallet?.name ?? "Your wallet"}
        </p>
        {read && (
          <>
            <p className={w.address}>{read.address}</p>
            <button type="button" data-quiet onClick={() => copy(read.address)}>
              Copy address
            </button>
            {copied && <p role="status">{copied}</p>}
            <p className={w.row}>
              <span>CKB in your wallet</span>
              <strong>{roundedAmount(read.balance)}</strong>
            </p>
          </>
        )}
        {account.status === "failed" && <p role="alert">Couldn't read your wallet. {account.error}</p>}
        <a className={w.profile} href={PROFILE_HASH} onClick={() => menu.current?.hidePopover()}>
          Your profile
        </a>
        <p className={w.note}>
          Your channels stay with this browser's node. Connect the same JoyID account again to keep trading.
        </p>
        <button type="button" data-quiet onClick={leave}>
          Disconnect
        </button>
      </div>
    </>
  );
}
