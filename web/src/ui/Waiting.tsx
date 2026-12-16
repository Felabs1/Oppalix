// The page's loading animation (Felix, 2026-12-16): a spinner beside the words for whatever the page is
// waiting on. The spinner is a native <progress> with no value, which assistive technology reads as busy,
// named by the words beside it (Modern Web Guidance's spinner guide). Styles: ui.module.css.
import { type ReactNode, useId } from "react";
import s from "./ui.module.css";

type Props = { children: ReactNode; className?: string; active?: boolean };

/** A line of text with a spinner in front while `active` (the default); without it, just the text. */
export function Waiting({ children, className, active = true }: Props) {
  const textId = useId();
  if (!active) return <p className={className}>{children}</p>;
  return (
    <p className={className ? `${s.waiting} ${className}` : s.waiting}>
      <progress className={s.spinner} aria-labelledby={textId} />
      <span id={textId}>{children}</span>
    </p>
  );
}

/** The spinner alone, where the words around it already say what's happening: a button, a swap step. */
export function Spinner() {
  return <progress className={s.spinner} aria-hidden="true" />;
}
