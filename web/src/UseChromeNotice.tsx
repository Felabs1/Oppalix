// Shown when the page isn't cross-origin isolated. For the hackathon, Oppalix isolates the
// page with Document-Isolation-Policy, which only Chromium browsers support (D23).
import s from "./page/page.module.css";

export function UseChromeNotice() {
  return (
    <main className={s.page}>
      <div className={s.frame}>
        <h1>Please open Oppalix in Chrome or Edge</h1>
        <p>
          Oppalix runs a Fiber node inside this page. For now, the browser features it needs only work in Chrome and
          Edge.
        </p>
      </div>
    </main>
  );
}
