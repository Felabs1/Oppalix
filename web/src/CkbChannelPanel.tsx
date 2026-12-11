// Opens the trader's CKB channel with the maker (D24), one click per step:
// prepare (Fiber negotiates with the maker), sign (JoyID's popup), then wait until it's ready.
// Signing gets its own click because browsers only allow popups right after a click.
import { ccc } from "@ckb-ccc/connector-react";
import type { Channel, CkbJsonRpcTransaction } from "@nervosnetwork/fiber-js";
import { useCallback, useEffect, useState } from "react";
import { ChannelState } from "./ChannelState.tsx";
import { findCkbChannel, MIN_CHANNEL_CKB, parseChannelCkb, prepareCkbChannel } from "./fiber/ckb-channel.ts";
import { startNode } from "./fiber/node.ts";
import { signFundingTx, walletFundingLock } from "./wallet/funding.ts";

type Step =
  | { name: "checking" }
  | { name: "none" }
  | { name: "busy"; doing: string }
  | { name: "sign"; channelId: `0x${string}`; tx: CkbJsonRpcTransaction; ckb: bigint }
  | { name: "open"; channel: Channel }
  | { name: "failed"; message: string };

const POLL_MS = 3_000;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function CkbChannelPanel() {
  const signer = ccc.useSigner();
  const [step, setStep] = useState<Step>({ name: "checking" });
  const [amount, setAmount] = useState(String(MIN_CHANNEL_CKB));

  const refresh = useCallback(async () => {
    const channel = await findCkbChannel(await startNode());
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

  const run = (doing: string, action: () => Promise<void>) => {
    setStep({ name: "busy", doing });
    action().catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };

  const prepare = (wallet: ccc.Signer) =>
    run("Agreeing the channel with the Oppalix maker…", async () => {
      const ckb = parseChannelCkb(amount);
      const fiber = await startNode();
      const result = await prepareCkbChannel(fiber, ckb, await walletFundingLock(wallet));
      setStep({ name: "sign", channelId: result.channel_id, tx: result.unsigned_funding_tx, ckb });
    });

  const sign = (wallet: ccc.Signer, channelId: `0x${string}`, tx: CkbJsonRpcTransaction) =>
    run("Waiting for your signature in JoyID…", async () => {
      const fiber = await startNode();
      let signed: CkbJsonRpcTransaction;
      try {
        signed = await signFundingTx(wallet, tx);
      } catch (error) {
        // Not submitted yet, so the request can still be cancelled; after submitting it can't
        // (fiber.world External Funding). Otherwise it would wait out Fiber's 5-minute timeout.
        const cancelled = await fiber.abandonChannel({ channel_id: channelId }).then(
          () => "The channel request was cancelled.",
          (abandonError: unknown) =>
            `The channel request couldn't be cancelled (${messageOf(abandonError)}), so Fiber drops it after 5 minutes.`,
        );
        throw new Error(`${messageOf(error)} ${cancelled} Nothing left your wallet.`);
      }
      await fiber.submitSignedFundingTx({ channel_id: channelId, signed_funding_tx: signed });
      await refresh();
    });

  if (!signer) return <p>Connect your wallet to open a channel.</p>;
  if (step.name === "checking") return <p>Checking your channels…</p>;
  if (step.name === "busy") return <p>{step.doing}</p>;
  if (step.name === "failed") {
    return (
      <div role="alert">
        <p>Couldn't open the channel. {step.message}</p>
        <button type="button" onClick={() => run("Checking your channels…", refresh)}>
          Start again
        </button>
      </div>
    );
  }
  if (step.name === "sign") {
    return (
      <div>
        <p>
          The maker agreed to a {step.ckb.toString()} CKB channel. Sign the funding transaction in JoyID within 5
          minutes, or the maker drops it.
        </p>
        <button type="button" onClick={() => sign(signer, step.channelId, step.tx)}>
          Sign with JoyID
        </button>
      </div>
    );
  }
  if (step.name === "open") return <ChannelState channel={step.channel} />;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        prepare(signer);
      }}
    >
      <label>
        CKB to put in your channel (at least {MIN_CHANNEL_CKB.toString()}, of which 100 is a reserve you get back when
        it closes) <input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>{" "}
      <button type="submit">Prepare the channel</button>
    </form>
  );
}
