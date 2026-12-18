// "What happens in those two seconds" (D38): a buy's steps, in the swap window's own words and look
// (swap-dialog/), ticking off over 2.1 s once the card is on screen. Only the total is measured: swaps on
// the live server took 2.10 to 2.63 s (D22); the gaps between steps are spaced for the eye.
// With reduced motion, the steps show as done at once.
import { useEffect, useRef, useState } from "react";
import d from "../swap-dialog/swap-dialog.module.css";
import { stepLabels } from "../swap-dialog/swap-text.ts";
import { Spinner } from "../ui/Waiting.tsx";
import s from "./cards.module.css";

const TOTAL_MS = 2100;
const STEP_DONE_MS = [200, 600, 1100, 1700, TOTAL_MS];

export function SwapReplay() {
  const card = useRef<HTMLDivElement>(null);
  const [runs, setRuns] = useState(0); // each run plays the swap again from 0 s
  const [elapsed, setElapsed] = useState(0);

  // The first run starts once most of the card is on screen, so the visitor sees it from the start.
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setRuns(1);
        watcher.disconnect();
      },
      { threshold: 0.6 },
    );
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (runs === 0) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setElapsed(TOTAL_MS);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const ms = Math.min(now - start, TOTAL_MS);
      setElapsed(ms);
      if (ms < TOTAL_MS) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [runs]);

  const doneCount = runs === 0 ? 0 : STEP_DONE_MS.filter((ms) => elapsed >= ms).length;
  const finished = doneCount === STEP_DONE_MS.length;
  const nowIndex = runs > 0 && !finished ? doneCount : -1;

  return (
    <div ref={card} className={s.card}>
      <div className={s.replayTop}>
        <p className={d.title}>{finished ? "Swap complete" : "Buying cWBTC"}</p>
        <span className={s.clock} aria-hidden="true">
          {(elapsed / 1000).toFixed(1)} s
        </span>
      </div>
      <ol className={d.progress}>
        {stepLabels("buy").map(([step, label], index) => (
          <li key={step} data-done={index < doneCount || undefined} data-now={index === nowIndex || undefined}>
            {index === nowIndex && <Spinner />}
            {label}
          </li>
        ))}
      </ol>
      <p className={s.replayEnd} data-shown={finished || undefined}>
        Both sides are done: you have the cWBTC, and the maker has the CKB.
      </p>
      <button
        type="button"
        data-quiet
        disabled={!finished}
        onClick={() => {
          setElapsed(0);
          setRuns((count) => count + 1);
        }}
      >
        Play it again
      </button>
    </div>
  );
}
