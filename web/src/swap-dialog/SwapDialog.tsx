// The swap in a modal (Felix, 2026-12-14): it opens when the trader presses Buy or Sell, shows each step as
// it happens, then what they got or why the swap stopped. It can't be closed while the swap runs; once it
// ends, Done or Esc closes it and the trade card is ready again. A native <dialog> opened with showModal(),
// which gives the backdrop, focus handling and Esc (Modern Web Guidance's dialog guide).
import { useEffect, useRef } from "react";
import type { SwapRun } from "../trade/use-swap.ts";
import { Spinner } from "../ui/Waiting.tsx";
import s from "./swap-dialog.module.css";
import { dialogTitle, resultLine, stepLabels, stoppedLine } from "./swap-text.ts";

export function SwapDialog({ run, onDone }: { run: SwapRun; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const running = run.ended === undefined;
  const labels = stepLabels(run.quote.side);
  // The step the swap is on: the first one not done yet, while it runs. It gets the loading spinner.
  const now = running ? labels.find(([step]) => !run.done.includes(step))?.[0] : undefined;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    if (!running) done.current?.focus(); // so Enter or Esc closes it once the swap has ended
  }, [running]);

  return (
    <dialog
      ref={dialog}
      className={s.dialog}
      aria-labelledby="swap-title"
      // Chromium's closedby (D23): "none" ignores Esc while the swap runs; onCancel covers the rest.
      {...{ closedby: running ? "none" : "closerequest" }}
      onCancel={(event) => running && event.preventDefault()}
      onClose={onDone}
    >
      <h1 id="swap-title" className={s.title}>
        {dialogTitle(run)}
      </h1>
      <ol className={s.progress} aria-live="polite">
        {labels.map(([step, label]) => (
          <li key={step} data-done={run.done.includes(step) || undefined} data-now={step === now || undefined}>
            {step === now && <Spinner />}
            {label}
          </li>
        ))}
      </ol>
      {running && <p className={s.note}>Keep this page open until the swap is done.</p>}
      {run.ended === "ok" && <p className={s.result}>{resultLine(run.quote)}</p>}
      {run.ended !== undefined && run.ended !== "ok" && <p role="alert">{stoppedLine(run.ended)}</p>}
      {!running && (
        <form method="dialog">
          <button ref={done} type="submit" className={s.done}>
            Done
          </button>
        </form>
      )}
    </dialog>
  );
}
