"use client";

import { useEffect, useState } from "react";
import { AnswerView } from "../answer/answer-view";
import type { TurnData } from "../../lib/chat-client";

/** Split into whole words with their spaces, so a number is never shown half-written. */
export function revealSteps(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [];
}

function prefersReducedMotion(): boolean {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/**
 * Shows an answer the server already validated. The conclusion appears word by
 * word, then the full answer with its cards and tables. Screen readers get the
 * whole text at once. Nothing here changes or adds a value.
 */
export function RevealAnswer({ result, delayMs }: { result: TurnData; delayMs: number }) {
  const words = revealSteps(result.response.answer);
  const animate = delayMs > 0 && words.length > 1 && !prefersReducedMotion();
  const [shown, setShown] = useState(animate ? 0 : words.length);

  useEffect(() => {
    if (shown >= words.length) return;
    const timer = setTimeout(() => setShown((count) => count + 1), delayMs);
    return () => clearTimeout(timer);
  }, [shown, words.length, delayMs]);

  if (shown >= words.length) return <AnswerView response={result.response} />;
  return (
    <div className="flex flex-col gap-2">
      <p className="sr-only">{result.response.answer}</p>
      <p aria-hidden="true" data-testid="revealing" className="whitespace-pre-wrap text-base leading-7 text-[var(--gsr-text)]">
        {words.slice(0, shown).join("")}
        <span className="ml-0.5 inline-block h-4 w-2 animate-pulse rounded-sm bg-[var(--gsr-accent)] align-middle" />
      </p>
    </div>
  );
}
