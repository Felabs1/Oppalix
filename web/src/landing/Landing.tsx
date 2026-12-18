// The landing page (D38): what Oppalix does, shown with the live market, then one way into the app at /app/.
// Written for traders, so Fiber is named only in the footer (Felix: users shouldn't need to know it).
import h from "../page/header.module.css";
import { LogoMark } from "../ui/icons.tsx";
import { Compare } from "./Compare.tsx";
import { LiveMarket } from "./LiveMarket.tsx";
import s from "./landing.module.css";
import { Replay, Steps, Video } from "./Sections.tsx";

const APP_URL = "/app/";
const CODE_URL = "https://github.com/Felabs1/Oppalix";

export function Landing() {
  return (
    <div className={s.page}>
      <header className={h.header}>
        <div className={h.brand}>
          <LogoMark />
          <span className={h.name}>Oppalix</span>
          <span className={h.network}>CKB Testnet</span>
        </div>
        <a className={s.primary} href={APP_URL}>
          Open the app
        </a>
      </header>

      <main>
        <div className={s.hero}>
          <section aria-labelledby="hero-title">
            <h1 id="hero-title" className={s.title}>
              <span>Trade fast.</span> <span>Keep your funds.</span>
            </h1>
            <p className={s.lead}>
              Swap CKB and cWBTC, Bitcoin on CKB, in about two seconds. Your money stays in a channel that only you and
              the market maker can move, and you can take it back to your wallet at any time.
            </p>
            <div className={s.actions}>
              <a className={s.primary} href={APP_URL}>
                Open the app
              </a>
              <a className={s.quiet} href="#demo">
                Watch the demo
              </a>
            </div>
            <p className={s.note}>
              Nothing to install and no seed phrase. Runs on CKB Testnet, in desktop Chrome or Edge.
            </p>
          </section>
          <LiveMarket />
        </div>

        <Compare />
        <Replay />
        <Video />
        <Steps />
      </main>

      <footer className={s.footer}>
        <p>Built on Fiber Network and Nervos CKB. Testnet only, so no real money is involved.</p>
        <a href={CODE_URL}>Code on GitHub</a>
      </footer>
    </div>
  );
}
