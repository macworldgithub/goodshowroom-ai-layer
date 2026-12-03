"use client";

import { useId, type FormEvent, type KeyboardEvent } from "react";
import { hasMessageText, MAX_MESSAGE_CHARACTERS, messageLength } from "../../lib/message-limits";
import { cn } from "../../lib/utils";

export type ComposerProps = {
  /** The unsent text. The parent owns it and keeps it in memory only. */
  value: string;
  onValueChange: (value: string) => void;
  /** Called with the exact text when the message is allowed. The parent decides when to clear it. */
  onSubmit: (message: string) => void;
  /** True while the chat has an active turn. It blocks a second submission. */
  busy?: boolean;
  /** Set when the composer cannot be used at all. The text explains why. */
  unavailableReason?: string;
  maxCharacters?: number;
};

/**
 * Multiline message box. Enter sends, Shift+Enter adds a line, and Enter during
 * input-method composition never sends. The count uses Unicode characters, like the API.
 * The component stores nothing and sends nothing by itself.
 */
export function Composer({ value, onValueChange, onSubmit, busy = false, unavailableReason, maxCharacters = MAX_MESSAGE_CHARACTERS }: ComposerProps) {
  const id = useId();
  const count = messageLength(value);
  const over = count > maxCharacters;
  const unavailable = unavailableReason !== undefined;
  const canSend = !unavailable && !busy && !over && hasMessageText(value);

  function submit() {
    if (canSend) onSubmit(value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // keyCode 229 marks IME composition in browsers that omit `isComposing` on the final key.
    if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
  }

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  const helpId = `${id}-help`;
  const countId = `${id}-count`;
  return (
    <form onSubmit={onFormSubmit} aria-label="Send a message"
      className="flex flex-col gap-1 rounded-3xl border border-[var(--gsr-border)] bg-[var(--gsr-rail)] px-4 pt-3 pb-2 shadow-[0_8px_30px_rgba(24,24,27,0.08)] focus-within:border-[var(--gsr-accent)] focus-within:ring-2 focus-within:ring-[var(--gsr-accent)] focus-within:shadow-[0_8px_30px_rgba(101,163,13,0.14)]">
      <label htmlFor={`${id}-input`} className="sr-only">Your question</label>
      <textarea
        id={`${id}-input`}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={onKeyDown}
        disabled={unavailable}
        rows={1}
        placeholder={unavailable ? "" : "Ask about leads, sites or results"}
        aria-describedby={`${helpId} ${countId}`}
        aria-invalid={over || undefined}
        className="field-sizing-content max-h-52 min-h-[44px] w-full resize-none border-0 bg-transparent px-1 py-2 text-base leading-6 text-[var(--gsr-text)] placeholder:text-[var(--gsr-muted)] focus:outline-none disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]"
      />
      <div className="flex items-center justify-between gap-3">
        <p id={helpId} className="min-w-0 text-xs text-[var(--gsr-muted)]">
          {unavailable ? unavailableReason : "Enter to send, Shift+Enter for a new line"}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          <p id={countId} className={cn("text-xs tabular-nums", over ? "font-semibold text-red-800" : "text-[var(--gsr-muted)]")}>
            <span aria-hidden="true">{count.toLocaleString("en-US")} / {maxCharacters.toLocaleString("en-US")}</span>
            <span className="sr-only">{`${count} of ${maxCharacters} characters`}</span>
            {over ? <span> Too long. Remove {(count - maxCharacters).toLocaleString("en-US")}.</span> : null}
          </p>
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gsr-accent)] text-white transition-colors hover:bg-[var(--gsr-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 16V4" /><path d="M4.5 9.5 10 4l5.5 5.5" />
            </svg>
          </button>
        </div>
      </div>
    </form>
  );
}
