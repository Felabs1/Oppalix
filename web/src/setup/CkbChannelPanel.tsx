// Setup step 2: opens the trader's CKB channel with the maker (D24), one click per step: prepare (check
// the wallet's free CKB, then Fiber agrees the channel with the maker), sign (JoyID's popup), then wait
// until it's ready. Failures show in plain words (opening-errors.ts). Signing gets its
// own click because browsers only allow popups right after a click.
import { ccc } from "@ckb-ccc/connector-react";
import type { CkbJsonRpcTransaction } from "@nervosnetwork/fiber-js";
import { useState } from "react";
import { checkWalletCovers, MIN_CHANNEL_CKB, parseChannelCkb, prepareCkbChannel } from "../channels/ckb-channel.ts";
import { openingErrorText } from "../channels/opening-errors.ts";
import { refreshChannels, useChannels } from "../channels/use-channels.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { Waiting } from "../ui/Waiting.tsx";
import { signFundingTx, walletFundingLock } from "../wallet/funding.ts";
import { ChannelState } from "./ChannelState.tsx";
import s from "./setup.module.css";

type Step =
  | { name: "idle" }
  | { name: "busy"; doing: string }
  | { name: "sign"; channelId: `0x${string}`; tx: CkbJsonRpcTransaction; ckb: bigint }
  | { name: "failed"; message: string };

export function CkbChannelPanel() {
  const signer = ccc.useSigner();
  const channels = useChannels();
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [amount, setAmount] = useState(String(MIN_CHANNEL_CKB));

  const run = (doing: string, action: () => Promise<void>) => {
    setStep({ name: "busy", doing });
    action().catch((error: unknown) => setStep({ name: "failed", message: openingErrorText(error) }));
  };

  const prepare = (wallet: ccc.Signer) =>
    run("Checking your wallet…", async () => {
      const ckb = parseChannelCkb(amount);
      checkWalletCovers(await wallet.getBalance(), ckb);
      setStep({ name: "busy", doing: "Agreeing the channel with the maker…" });
      const result = await prepareCkbChannel(await startNode(), ckb, await walletFundingLock(wallet));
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
      await refreshChannels();
      setStep({ name: "idle" });
    });

  if (!signer) return null;
  if (channels.status === "checking") return <Waiting>Checking your channels…</Waiting>;
  if (channels.status === "failed") return <p role="alert">Couldn't read your channels. {channels.error}</p>;
  // Signing comes before the channel's state: the channel list shows the new channel while it waits for
  // the signature, and its "Opening" state would otherwise hide the Sign button.
  if (step.name === "busy") return <Waiting>{step.doing}</Waiting>;
  if (step.name === "sign") {
    return (
      <>
        <p>
          The maker agreed to a {step.ckb.toString()} CKB channel. Sign the funding transaction in JoyID within 5
          minutes, or the maker drops it.
        </p>
        <button type="button" onClick={() => sign(signer, step.channelId, step.tx)}>
          Sign with JoyID
        </button>
      </>
    );
  }
  if (channels.ckb) return <ChannelState channel={channels.ckb} />;
  return (
    <>
      {step.name === "failed" && <p role="alert">Couldn't open the channel. {step.message}</p>}
      <p>
        You pay for swaps from this channel. It needs at least {MIN_CHANNEL_CKB.toString()} CKB: 100 to spend, and a 100
        CKB reserve you get back when the channel closes.
      </p>
      <form
        className={s.row}
        onSubmit={(event) => {
          event.preventDefault();
          prepare(signer);
        }}
      >
        <label className={s.field}>
          CKB to put in
          <input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <button type="submit">Open the channel</button>
      </form>
    </>
  );
}
