// Your node's own CKB, and the button that tops it up from your wallet (W5, D24). The node pays its
// reserve from this when it accepts the maker's cWBTC channel. Two clicks, like opening a channel: one
// builds the transfer and shows what it does, one signs it in JoyID. See wallet/top-up.ts. Once the cWBTC
// channel exists the section hides, so spending the reserve doesn't ask for another top-up.
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { findCwbtcChannel } from "./channels/cwbtc-channel.ts";
import { startNode } from "./fiber/node.ts";
import { messageOf } from "./message-of.ts";
import { buildTopUp, nodeLock, type TopUpTx } from "./wallet/node-top-up.ts";
import { sendPreparedTx } from "./wallet/send-prepared.ts";
import { NODE_CKB_TARGET, topUpAmount } from "./wallet/top-up.ts";

const CHECK_MS = 10_000;
const ckbOf = (shannons: bigint) => ccc.fixedPointToString(shannons);

type Node = { address: string; lock: ccc.Script; balance: bigint; hasCwbtcChannel: boolean } | { error: string };
type Step =
  | { name: "idle" }
  | { name: "busy"; doing: string }
  | { name: "review"; topUp: TopUpTx }
  | { name: "sent"; txHash: string }
  | { name: "failed"; message: string };

export function NodeTopUp() {
  const signer = ccc.useSigner();
  const [node, setNode] = useState<Node>();
  const [step, setStep] = useState<Step>({ name: "idle" });

  // The balance is read again every few seconds, so a confirmed top-up shows without a reload.
  useEffect(() => {
    if (!signer) return;
    let shown = true;
    const read = async () => {
      const fiber = await startNode();
      const [lock, channel] = await Promise.all([nodeLock(fiber), findCwbtcChannel(fiber)]);
      const balance = await signer.client.getBalance([lock]);
      const address = ccc.Address.fromScript(lock, signer.client).toString();
      if (shown) setNode({ address, lock, balance, hasCwbtcChannel: channel !== undefined });
    };
    const check = () => read().catch((error: unknown) => shown && setNode({ error: messageOf(error) }));
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [signer]);

  if (!signer) return null;
  if (!node) return <p>Reading your node's CKB…</p>;
  if ("error" in node) return <p role="alert">Couldn't read your node's CKB. {node.error}</p>;
  if (node.hasCwbtcChannel) return null;

  const amount = topUpAmount(node.balance);
  const run = (doing: string, action: () => Promise<Step>) => {
    setStep({ name: "busy", doing });
    action()
      .then(setStep)
      .catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };
  const build = () =>
    run("Building the transfer…", async () => ({
      name: "review",
      topUp: await buildTopUp(signer, node.lock, amount),
    }));
  const send = (topUp: TopUpTx) =>
    run("Waiting for your signature in JoyID…", async () => ({
      name: "sent",
      txHash: await sendPreparedTx(signer, topUp.tx),
    }));

  return (
    <dl>
      <dt>Your node's CKB</dt>
      <dd>
        <code>{node.address}</code>, {ckbOf(node.balance)} CKB
      </dd>
      {amount === 0n && <dd>Enough for the cWBTC channel's reserve.</dd>}
      {amount > 0n && step.name === "busy" && <dd>{step.doing}</dd>}
      {amount > 0n && step.name === "review" && (
        <dd>
          This sends {ckbOf(step.topUp.ckb)} CKB from your wallet to your node, with a {ckbOf(step.topUp.fee)} CKB
          network fee.{" "}
          <button type="button" onClick={() => send(step.topUp)}>
            Sign with JoyID
          </button>
        </dd>
      )}
      {amount > 0n && step.name === "sent" && (
        <dd>
          Sent <code>{step.txHash}</code>. The balance above updates once CKB confirms it, usually within a minute.
        </dd>
      )}
      {amount > 0n && (step.name === "idle" || step.name === "failed") && (
        <dd>
          {step.name === "failed" && <span role="alert">Couldn't top up your node. {step.message} </span>}
          To accept the cWBTC channel, your node needs {ckbOf(NODE_CKB_TARGET)} CKB of its own. About 185 CKB of it goes
          into the channel as a reserve, which comes back to your wallet when the channel closes; the rest stays with
          your node.{" "}
          <button type="button" onClick={build}>
            Prepare a {ckbOf(amount)} CKB transfer
          </button>
        </dd>
      )}
    </dl>
  );
}
