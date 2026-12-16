// Setup step 3: tops up your node's own CKB from your wallet (W5, D24). The node pays its reserve from
// this when it accepts the maker's cWBTC channel. Two clicks, like opening a channel: one builds the
// transfer and shows what it does, one signs it in JoyID. See wallet/top-up.ts.
import { ccc } from "@ckb-ccc/connector-react";
import { useState } from "react";
import { messageOf } from "../message-of.ts";
import { Waiting } from "../ui/Waiting.tsx";
import { buildTopUp, type TopUpTx } from "../wallet/node-top-up.ts";
import { sendPreparedTx } from "../wallet/send-prepared.ts";
import { NODE_CKB_TARGET, topUpAmount } from "../wallet/top-up.ts";
import type { NodeCkb } from "./use-node-ckb.ts";

const ckbOf = (shannons: bigint) => ccc.fixedPointToString(shannons);

type Step =
  | { name: "idle" }
  | { name: "busy"; doing: string }
  | { name: "review"; topUp: TopUpTx }
  | { name: "sent"; txHash: string }
  | { name: "failed"; message: string };

export function NodeTopUp({ node }: { node: NodeCkb | undefined }) {
  const signer = ccc.useSigner();
  const [step, setStep] = useState<Step>({ name: "idle" });

  if (!signer) return null;
  if (!node) return <Waiting>Reading your node's CKB…</Waiting>;
  if ("error" in node) return <p role="alert">Couldn't read your node's CKB. {node.error}</p>;

  const amount = topUpAmount(node.balance);
  const run = (doing: string, action: () => Promise<Step>) => {
    setStep({ name: "busy", doing });
    action()
      .then(setStep)
      .catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };
  const build = () =>
    run("Building the transfer…", async () => ({ name: "review", topUp: await buildTopUp(signer, node.lock, amount) }));
  const send = (topUp: TopUpTx) =>
    run("Waiting for your signature in JoyID…", async () => ({
      name: "sent",
      txHash: await sendPreparedTx(signer, topUp.tx),
    }));

  const balance = (
    <p>
      Your node has {ckbOf(node.balance)} of the {ckbOf(NODE_CKB_TARGET)} CKB it needs. <code>{node.address}</code>
    </p>
  );
  if (step.name === "busy") return <Waiting>{step.doing}</Waiting>;
  if (step.name === "review") {
    return (
      <>
        <p>
          This sends {ckbOf(step.topUp.ckb)} CKB from your wallet to your node, with a {ckbOf(step.topUp.fee)} CKB
          network fee.
        </p>
        <button type="button" onClick={() => send(step.topUp)}>
          Sign with JoyID
        </button>
      </>
    );
  }
  if (step.name === "sent") {
    return (
      <>
        {balance}
        <Waiting>
          Sent <code>{step.txHash}</code>. This step is done once CKB confirms it, usually within a minute.
        </Waiting>
      </>
    );
  }
  return (
    <>
      {step.name === "failed" && <p role="alert">Couldn't top up your node. {step.message}</p>}
      <p>
        Your node puts about 185 CKB into the cWBTC channel as its reserve, which comes back to your wallet when the
        channel closes.
      </p>
      {balance}
      <button type="button" onClick={build}>
        Send {ckbOf(amount)} CKB to your node
      </button>
    </>
  );
}
