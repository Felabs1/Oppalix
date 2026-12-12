// The connected wallet's Testnet address and CKB balance, as in the docs' ConnectWallet example:
// https://docs.nervos.org/docs/integrate-wallets/ccc-wallet
// The balance is CCC's getBalance, plain cells only, so the wallet's cWBTC, and the CKB its cells hold,
// are read apart (holdings/wallet-cwbtc.ts), and so is the CKB in all its cells (holdings/wallet-capacity.ts).
// The balance is read again every 10 s, because the app's own transactions move the wallet's CKB
// (funding the channel, topping up the node); read once, it went stale (W4). App.tsx reads it once and
// passes it to the header and the balances card.
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { readWalletCapacity } from "../holdings/wallet-capacity.ts";
import { readWalletCwbtc, type WalletCwbtc } from "../holdings/wallet-cwbtc.ts";
import { messageOf } from "../message-of.ts";

const CHECK_MS = 10_000;

export type WalletAccount =
  | { status: "none" }
  | { status: "reading" }
  | { status: "read"; address: string; balance: bigint; cwbtc: WalletCwbtc; capacity: bigint }
  | { status: "failed"; error: string };

export function useWalletAccount(): WalletAccount {
  const signer = ccc.useSigner();
  const [account, setAccount] = useState<WalletAccount>({ status: "none" });

  useEffect(() => {
    if (!signer) return setAccount({ status: "none" });
    setAccount({ status: "reading" });
    let shown = true;
    const read = async () => {
      const [address, balance, cwbtc, capacity] = await Promise.all([
        signer.getRecommendedAddress(),
        signer.getBalance(),
        readWalletCwbtc(signer),
        readWalletCapacity(signer),
      ]);
      if (shown) setAccount({ status: "read", address, balance, cwbtc, capacity });
    };
    const check = () =>
      read().catch((error: unknown) => {
        if (shown) setAccount({ status: "failed", error: messageOf(error) });
      });
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [signer]);

  return account;
}
