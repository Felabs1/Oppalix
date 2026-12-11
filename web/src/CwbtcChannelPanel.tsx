// The trader's cWBTC channel with our maker (W6). One click: the maker opens it and this page's node
// accepts it, paying its reserve from its own CKB (NodeTopUp). See channels/cwbtc-channel.ts.
import { ccc } from "@ckb-ccc/connector-react";
import { cccA } from "@ckb-ccc/connector-react/advanced";
import type { Channel } from "@nervosnetwork/fiber-js";
import { useCallback, useEffect, useState } from "react";
import { findCwbtcChannel, openCwbtcChannel } from "./channels/cwbtc-channel.ts";
import { startNode } from "./fiber/node.ts";
import { messageOf } from "./message-of.ts";

const POLL_MS = 3_000;
// cWBTC has 8 decimals, like CKB.
const cwbtcOf = (amount: string) => ccc.fixedPointToString(BigInt(amount));

type Step =
  | { name: "checking" }
  | { name: "none" }
  | { name: "busy" }
  | { name: "open"; channel: Channel }
  | { name: "failed"; message: string };

export function CwbtcChannelPanel() {
  const signer = ccc.useSigner();
  const [step, setStep] = useState<Step>({ name: "checking" });

  const refresh = useCallback(async () => {
    const channel = await findCwbtcChannel(await startNode());
    setStep(channel ? { name: "open", channel } : { name: "none" });
  }, []);

  useEffect(() => {
    refresh().catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  }, [refresh]);

  // Until the channel is ready, check its state every few seconds.
  const waiting = step.name === "open" && step.channel.state.state_name !== "ChannelReady";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => refresh().catch(() => undefined), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  if (!signer) return null;

  const open = () => {
    setStep({ name: "busy" });
    (async () => {
      // The reserve goes back to the wallet's own address when the channel closes.
      const { script } = await signer.getRecommendedAddressObj();
      await openCwbtcChannel(await startNode(), cccA.JsonRpcTransformers.scriptFrom(script));
      await refresh();
    })().catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };

  if (step.name === "checking") return <p>Checking for your cWBTC channel…</p>;
  if (step.name === "busy") return <p>The maker is opening your cWBTC channel, and your node is accepting it…</p>;
  if (step.name === "open") {
    const { channel } = step;
    return (
      <dl>
        <dt>Your cWBTC channel</dt>
        {channel.state.state_name === "ChannelReady" ? (
          <dd>ready: you can receive up to {cwbtcOf(channel.remote_balance)} cWBTC</dd>
        ) : (
          <dd>
            not ready yet ({channel.state.state_name}). It's ready once its funding transaction is confirmed on CKB,
            usually within about two minutes.
          </dd>
        )}
      </dl>
    );
  }
  return (
    <dl>
      <dt>Your cWBTC channel</dt>
      {step.name === "failed" && <dd role="alert">Couldn't open your cWBTC channel. {step.message}</dd>}
      <dd>
        To receive cWBTC, you need a channel the maker opens to you, carrying up to 0.001 cWBTC. Your node puts in only
        its reserve, from its own CKB above.{" "}
        <button type="button" onClick={open}>
          Open your cWBTC channel
        </button>
      </dd>
    </dl>
  );
}
