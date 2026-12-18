// The landing page's middle (D38), after the speed-or-safety comparison: what happens in a swap's two
// seconds, the demo video, and how to start.

import c from "./cards.module.css";
import { SwapReplay } from "./SwapReplay.tsx";
import s from "./sections.module.css";

const STEPS = [
  {
    title: "Connect JoyID",
    text: "Sign in with your passkey. You need about 500 Testnet CKB, free from faucet.nervos.org.",
  },
  {
    title: "Open your channels",
    text: "Once, with the market maker: one for CKB and one for cWBTC. It takes a few minutes, and the CKB you put in comes back when you withdraw.",
  },
  {
    title: "Trade in seconds",
    text: "Buy or sell at the live market price, plus a 1% spread. Withdraw to your wallet whenever you want.",
  },
];

const VIDEO_URL = "https://youtu.be/N71U5o8t-KQ";
const THUMBNAIL_URL = "https://img.youtube.com/vi/N71U5o8t-KQ/maxresdefault.jpg";

export function Replay() {
  return (
    <section className={s.replay} aria-labelledby="replay-title">
      <div className={s.replayText}>
        <h2 id="replay-title" className={s.heading}>
          What happens in those two seconds
        </h2>
        <p>
          Your node and the market maker swap through two payments locked to the same secret. The maker can only collect
          your CKB once your cWBTC has arrived, so either both payments go through or neither does.
        </p>
        <p>Nothing waits for a block. It all happens inside your channels.</p>
      </div>
      <SwapReplay />
    </section>
  );
}

export function Video() {
  return (
    <section id="demo" className={s.video} aria-labelledby="video-title">
      <h2 id="video-title" className={s.heading}>
        Watch a full trade
      </h2>
      <a className={c.thumbnail} href={VIDEO_URL} target="_blank" rel="noopener">
        <img src={THUMBNAIL_URL} width="1280" height="720" loading="lazy" alt="Watch the Oppalix demo on YouTube" />
        <span className={c.play} aria-hidden="true" />
      </a>
      <p className={c.caption}>
        The 5-minute demo: a short pitch, then one full trade on the live site. It opens on YouTube.
      </p>
    </section>
  );
}

export function Steps() {
  return (
    <section className={s.steps} aria-labelledby="steps-title">
      <h2 id="steps-title" className={s.heading}>
        Start trading in three steps
      </h2>
      <ol className={s.stepList}>
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <span className={s.number} aria-hidden="true">
              {index + 1}
            </span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
