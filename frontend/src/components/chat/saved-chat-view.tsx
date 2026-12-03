"use client";

import { RevealAnswer } from "./reveal-answer";
import { ErrorNotice } from "../answer/error-notice";
import { Alert, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { STAGES, type Stage } from "../../lib/chat-client";
import type { SavedChatController, Turn } from "./use-saved-chat";

const STAGE_TEXT: Record<Stage, string> = {
  received: "Question received",
  checking_access: "Checking your access",
  reading_data: "Reading your permitted data",
  checking_answer: "Checking the numbers",
  saving: "Saving the answer",
};

/** Live progress from fixed server stages. With no stage yet, the plain loading text shows. */
function Progress({ stage }: { stage: Stage | null }) {
  const reached = stage ? STAGES.indexOf(stage) : -1;
  return (
    <div className="flex flex-col gap-1.5">
      <p role="status" className="flex items-center gap-2 text-sm font-medium text-[var(--gsr-text)]">
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--gsr-accent)]" aria-hidden="true" />
        {stage ? `${STAGE_TEXT[stage]}.` : "Preparing your answer."}
      </p>
      {reached >= 0 ? (
        <ol className="flex flex-col gap-0.5 pl-4 text-xs text-[var(--gsr-muted)]" aria-label="Progress">
          {STAGES.slice(0, reached).map((done) => <li key={done}>{STAGE_TEXT[done]}: done</li>)}
        </ol>
      ) : null}
    </div>
  );
}

const action = "mt-2 min-h-[44px] rounded-lg border border-[var(--gsr-border)] bg-[var(--gsr-card)] px-4 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]";

function TurnStatus({ turn, controller, revealDelayMs }: { turn: Turn; controller: SavedChatController; revealDelayMs: number }) {
  switch (turn.state) {
    case "sending":
      return <Progress stage={turn.stage} />;
    case "checking":
      return <p role="status" className="text-sm text-slate-700">Checking whether your question was saved.</p>;
    case "answered":
      return turn.result ? <RevealAnswer result={turn.result} delayMs={revealDelayMs} /> : null;
    case "processing":
      return (
        <Alert tone="info" role="status">
          <AlertTitle>Still working</AlertTitle>
          <p>The server is still preparing this answer. Check again in a moment.</p>
          <button type="button" className={action} disabled={controller.busy} onClick={() => void controller.checkStatus(turn.requestId)}>Check again</button>
        </Alert>
      );
    case "unknown":
      return (
        <Alert tone="warning" role="alert">
          <AlertTitle>Save status unknown</AlertTitle>
          <p>We could not confirm whether this question was saved. Check its status. It will not be run twice.</p>
          <button type="button" className={action} disabled={controller.busy} onClick={() => void controller.checkStatus(turn.requestId)}>Check status</button>
        </Alert>
      );
    case "failed":
      return (
        <Alert tone="danger" role="alert">
          <AlertTitle>Not saved</AlertTitle>
          <p>{turn.error ? turn.error.message : "The server confirmed this question was not saved."} You can send the same question again.</p>
          <button type="button" className={action} disabled={controller.busy} onClick={() => void controller.retry(turn.requestId)}>Try again</button>
        </Alert>
      );
    case "error":
      return turn.error ? <ErrorNotice error={turn.error} /> : null;
  }
}

/** The saved conversation: each question, then one complete answer or a truthful status. */
export function SavedChatView({ controller, revealDelayMs = 35 }: { controller: SavedChatController; revealDelayMs?: number }) {
  const { turns, createError, blockedReason } = controller;
  return (
    <div className="flex flex-col gap-6">
      {turns.length === 0 && !createError ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <h2 className="flex items-center gap-2.5 text-3xl font-semibold tracking-tight text-[var(--gsr-text)]">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7 text-[var(--gsr-accent)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93 4.93 19.07" />
            </svg>
            What would you like to know?
          </h2>
          <p className="text-sm text-[var(--gsr-muted)]">Ask a question about your permitted data to start a saved chat.</p>
        </div>
      ) : null}
      <ol className="flex flex-col gap-6" aria-label="Messages">
        {turns.map((turn) => (
          <li key={turn.requestId} className="flex flex-col gap-3">
            <div className="self-end max-w-[85%] rounded-2xl rounded-br-md bg-[var(--gsr-rail)] px-4 py-3 text-[var(--gsr-text)] ring-1 ring-[var(--gsr-border)]">
              <p className="sr-only">You asked:</p>
              <p className="whitespace-pre-wrap break-words">{turn.message}</p>
            </div>
            <div className="flex flex-col gap-2">
              <TurnStatus turn={turn} controller={controller} revealDelayMs={revealDelayMs} />
              {turn.state === "answered" ? (
                <Badge tone={turn.saved ? "good" : "warning"} className="self-start" data-testid="save-state">{turn.saved ? "Saved" : "Not saved"}</Badge>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {createError ? <ErrorNotice error={createError} /> : null}
      {blockedReason ? <p role="status" className="text-sm text-slate-700">{blockedReason}</p> : null}
    </div>
  );
}
