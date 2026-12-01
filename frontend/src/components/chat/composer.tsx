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
    <form onSubmit={onFormSubmit} className="flex flex-col gap-2" aria-label="Send a message">
      <label htmlFor={`${id}-input`} className="text-sm font-medium text-slate-900">Your question</label>
      <textarea
        id={`${id}-input`}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={onKeyDown}
        disabled={unavailable}
        rows={2}
        aria-describedby={`${helpId} ${countId}`}
        aria-invalid={over || undefined}
        className="field-sizing-content max-h-48 min-h-[44px] w-full resize-none rounded-lg border border-slate-300 bg-white p-3 text-base leading-6 text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100 disabled:text-slate-500"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={helpId} className="text-sm text-slate-600">
          {unavailable ? unavailableReason : "Press Enter to send. Press Shift+Enter for a new line."}
        </p>
        <div className="flex items-center gap-3">
          <p id={countId} className={cn("text-sm tabular-nums", over ? "font-semibold text-red-800" : "text-slate-600")}>
            <span aria-hidden="true">{count.toLocaleString("en-US")} / {maxCharacters.toLocaleString("en-US")}</span>
            <span className="sr-only">{`${count} of ${maxCharacters} characters`}</span>
            {over ? <span> Too long. Remove {(count - maxCharacters).toLocaleString("en-US")}.</span> : null}
          </p>
          <button
            type="submit"
            disabled={!canSend}
            className="min-h-[44px] min-w-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            Send
          </button>
        </div>
      </div>
      <p role="status" className="min-h-5 text-sm text-slate-700">{busy ? "Preparing your answer." : ""}</p>
    </form>
  );
}
