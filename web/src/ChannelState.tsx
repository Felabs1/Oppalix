// Shows the trader's CKB channel. Until it's ready, it also asks CKB about the funding transaction,
// so a transaction CKB rejected shows up as an error instead of "not ready" forever (W4, 2026-12-11).
import { ccc } from "@ckb-ccc/connector-react";
import type { Channel } from "@nervosnetwork/fiber-js";
import { useEffect, useState } from "react";
import { CancelOpening } from "./CancelOpening.tsx";
import { fundingTxStatus } from "./channels/funding-status.ts";

const CHECK_MS = 10_000;
const ckbOf = (shannons: string) => ccc.fixedPointToString(BigInt(shannons));

type OnChain = { text: string; rejected: boolean };

async function fundingStatus(txHash: string): Promise<OnChain> {
  const { status, reason } = await fundingTxStatus(txHash);
  if (status === "rejected") {
    return { text: `CKB rejected the funding transaction: ${reason ?? "no reason given"}`, rejected: true };
  }
  return { text: `Funding transaction: ${status === "unknown" ? "not seen by CKB yet" : status}`, rejected: false };
}

export function ChannelState({ channel }: { channel: Channel }) {
  const ready = channel.state.state_name === "ChannelReady";
  // channel_outpoint is the funding transaction's hash plus a 4-byte index; it's null until funding starts.
  const fundingTx = channel.channel_outpoint?.slice(0, 66);
  const [onChain, setOnChain] = useState<OnChain>();

  useEffect(() => {
    if (ready || !fundingTx) return;
    let shown = true;
    const check = () =>
      fundingStatus(fundingTx)
        .then((status) => shown && setOnChain(status))
        .catch(
          (error: unknown) => shown && setOnChain({ text: `Couldn't ask CKB: ${String(error)}`, rejected: false }),
        );
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [ready, fundingTx]);

  return (
    <dl>
      <dt>Your CKB channel</dt>
      {ready ? (
        <dd>ready: you can spend {ckbOf(channel.local_balance)} CKB</dd>
      ) : (
        <dd>
          not ready yet ({channel.state.state_name}). It's ready once its funding transaction is confirmed on CKB,
          usually within about two minutes.
        </dd>
      )}
      {!ready && fundingTx && (
        <dd>
          <code>{fundingTx}</code>
        </dd>
      )}
      {!ready && onChain && <dd role={onChain.rejected ? "alert" : undefined}>{onChain.text}</dd>}
      {!ready && onChain?.rejected && (
        <dd>
          <CancelOpening />
        </dd>
      )}
    </dl>
  );
}
