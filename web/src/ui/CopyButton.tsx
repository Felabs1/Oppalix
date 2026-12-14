// A Copy button for a piece of text, such as your wallet's address, as in Modern Web Guidance's copy-button
// guide: the Async Clipboard API writes the text, and a status line beside the button, always on the page,
// says in a few words whether it worked, then clears after a few seconds. The button is never disabled, so
// a failed copy can be tried again. VoiceOver skips a message identical to the last one, so a repeat gets a
// no-break space.
import { useEffect, useRef, useState } from "react";
import s from "./ui.module.css";

const SHOW_MS = 2_000;

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("");
  const last = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const report = (next: string) => {
    const shown = next === last.current ? `${next} ` : next;
    last.current = shown;
    clearTimeout(timer.current);
    setMessage(shown);
    timer.current = setTimeout(() => setMessage(""), SHOW_MS);
  };
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => report("Copied."),
      () => report("Couldn't copy."),
    );

  return (
    <span className={s.copy}>
      <button type="button" data-quiet onClick={copy}>
        {label}
      </button>
      <span role="status" className={s.copied}>
        {message}
      </span>
    </span>
  );
}
