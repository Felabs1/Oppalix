// Connects the trader's wallet and shows its Testnet address and CKB balance, as in the
// docs' ConnectWallet example: https://docs.nervos.org/docs/integrate-wallets/ccc-wallet
// The balance is read again every few seconds, because the app's own transactions move the
// wallet's CKB (funding the channel, cancelling an opening); read once, it went stale (W4).
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { messageOf } from "../message-of.ts";

const CHECK_MS = 10_000;

type Account = { address: string; balance: string } | { error: string };

export function WalletStatus() {
  const { open, wallet } = ccc.useCcc();
  const signer = ccc.useSigner();
  const [account, setAccount] = useState<Account | undefined>();

  useEffect(() => {
    setAccount(undefined);
    if (!signer) return;
    let shown = true;
    const read = async () => {
      const [address, balance] = await Promise.all([signer.getRecommendedAddress(), signer.getBalance()]);
      if (shown) setAccount({ address, balance: ccc.fixedPointToString(balance) });
    };
    const check = () =>
      read().catch((error: unknown) => {
        if (shown) setAccount({ error: messageOf(error) });
      });
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [signer]);

  if (!wallet || !signer) {
    return (
      <button type="button" onClick={open}>
        Connect your JoyID wallet
      </button>
    );
  }
  return (
    <dl>
      <dt>Your wallet ({wallet.name}, Testnet)</dt>
      {account === undefined && <dd>Reading your address and balance…</dd>}
      {account && "error" in account && <dd role="alert">Couldn't read your wallet. {account.error}</dd>}
      {account && "address" in account && (
        <dd>
          <code>{account.address}</code>, {account.balance} CKB
        </dd>
      )}
    </dl>
  );
}
