// Setup step 4: the trader's cWBTC channel with our maker (W6). One click: the maker opens it and this
// page's node accepts it, paying its reserve from its own CKB (step 3). See channels/cwbtc-channel.ts.
import { ccc } from "@ckb-ccc/connector-react";
import { cccA } from "@ckb-ccc/connector-react/advanced";
import { useState } from "react";
import { openCwbtcChannel } from "../channels/cwbtc-channel.ts";
import { refreshChannels, useChannels } from "../channels/use-channels.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { Waiting } from "../ui/Waiting.tsx";

type Step = { name: "idle" } | { name: "busy" } | { name: "failed"; message: string };

export function CwbtcChannelPanel() {
  const signer = ccc.useSigner();
  const channels = useChannels();
  const [step, setStep] = useState<Step>({ name: "idle" });

  if (!signer) return null;
  if (channels.status !== "read") return <Waiting>Checking your channels…</Waiting>;

  const open = () => {
    setStep({ name: "busy" });
    (async () => {
      // The reserve goes back to the wallet's own address when the channel closes.
      const { script } = await signer.getRecommendedAddressObj();
      await openCwbtcChannel(await startNode(), cccA.JsonRpcTransformers.scriptFrom(script));
      await refreshChannels();
      setStep({ name: "idle" });
    })().catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };

  if (channels.cwbtc) {
    return (
      <Waiting>
        The maker opened it and your node accepted it ({channels.cwbtc.state.state_name}). It's ready once its funding
        transaction is confirmed on CKB, usually within about two minutes.
      </Waiting>
    );
  }
  if (step.name === "busy")
    return <Waiting>The maker is opening your cWBTC channel, and your node is accepting it…</Waiting>;
  return (
    <>
      {step.name === "failed" && <p role="alert">Couldn't open your cWBTC channel. {step.message}</p>}
      <p>
        You receive cWBTC in this channel. The maker opens it with up to 0.001 cWBTC; your node puts in only its
        reserve.
      </p>
      <button type="button" onClick={open}>
        Open your cWBTC channel
      </button>
    </>
  );
}
