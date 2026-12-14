// The top of your profile page: the way back to trading, then your wallet and its address with a Copy
// button, and what everything you hold is worth. The wallet's name and icon come from CCC's useCcc(), as
// in the wallet menu (page/WalletMenu.tsx).
import { ccc } from "@ckb-ccc/connector-react";
import { shortId, usd } from "../format.ts";
import { CopyButton } from "../ui/CopyButton.tsx";
import s from "./profile.module.css";

export function ProfileTop({ address, total }: { address?: string; total?: number }) {
  const { wallet } = ccc.useCcc();
  return (
    <div className={s.top}>
      <a className={s.back} href="#top">
        Back to trading
      </a>
      <h1 id="profile-title" className={s.heading}>
        Your profile
      </h1>
      {address && (
        <div className={s.wallet}>
          {wallet && <img src={wallet.icon} alt={wallet.name} width={32} height={32} />}
          <span className={s.address}>{shortId(address)}</span>
          <CopyButton text={address} label="Copy address" />
        </div>
      )}
      {address && (
        <p>
          <span className={s.total}>{total === undefined ? "…" : usd(total)}</span>
          <span className={s.note}>in your channels and your JoyID wallet together</span>
        </p>
      )}
    </div>
  );
}
