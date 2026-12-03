"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError, CallResult } from "../../lib/api-call";
import type { ChatClient, SavedChat, Stage, TurnBody, TurnData } from "../../lib/chat-client";

export type TurnState =
  | "sending" // request sent, waiting for the one complete answer
  | "answered" // validated answer shown; `saved` says whether it was committed
  | "checking" // reading the request status after an uncertain save
  | "unknown" // save status could not be confirmed yet
  | "processing" // the server is still working on this request
  | "failed" // the server confirmed it was not saved; a safe retry is allowed
  | "error"; // a definite refusal; no retry is offered

export type Turn = {
  requestId: string;
  message: string;
  body: TurnBody;
  state: TurnState;
  saved: boolean;
  result: TurnData | null;
  error: ApiError | null;
  /** Latest server progress stage while sending. Display only. */
  stage: Stage | null;
};

const PENDING: TurnState[] = ["sending", "checking"];
const UNRESOLVED: TurnState[] = ["sending", "checking", "unknown", "processing"];
const ACCESS_CHANGED = new Set<ApiError["code"]>(["access_denied", "approval_required", "policy_changed", "authorization_unavailable"]);

export type SavedChatController = {
  turns: Turn[];
  busy: boolean;
  /** Why the composer cannot send now, or null when it can. */
  blockedReason: string | null;
  send: (message: string) => Promise<boolean>;
  checkStatus: (requestId: string) => Promise<void>;
  retry: (requestId: string) => Promise<void>;
  /** The chat could not be created. The question was not sent. */
  createError: ApiError | null;
};

/**
 * One saved chat in working memory only. One turn at a time. Each turn keeps
 * its request ID and exact body, so an uncertain save is checked by status and
 * a retry repeats the identical request; the server never runs it twice.
 * Results that arrive after the chat was replaced or the user signed out are dropped.
 */
export function useSavedChat({ client, newId, onSignedOut, onAccessChanged }: {
  client: ChatClient;
  newId: () => string;
  onSignedOut: () => void;
  onAccessChanged: () => void;
}): SavedChatController {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [stale, setStale] = useState(false);
  const chat = useRef<SavedChat | null>(null);
  const createId = useRef<string | null>(null);
  const alive = useRef(true);
  const [createError, setCreateError] = useState<ApiError | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const update = useCallback((requestId: string, patch: Partial<Turn>) => {
    if (!alive.current) return;
    setTurns((list) => list.map((turn) => (turn.requestId === requestId ? { ...turn, ...patch } : turn)));
  }, []);

  /** Apply a committed result. The chat version moves forward only. */
  const accept = useCallback((requestId: string, data: TurnData) => {
    if (!alive.current) return;
    if (chat.current && data.session_id === chat.current.id && data.version > chat.current.version) {
      chat.current = { ...chat.current, version: data.version };
    }
    update(requestId, { state: "answered", saved: data.persistence === "committed", result: data, error: null });
  }, [update]);

  const refusal = useCallback((requestId: string, error: ApiError) => {
    if (error.code === "version_conflict") setStale(true);
    if (ACCESS_CHANGED.has(error.code)) onAccessChanged();
    update(requestId, { state: "error", error });
  }, [onAccessChanged, update]);

  const checkStatus = useCallback(async (requestId: string) => {
    const current = chat.current;
    if (!current) return;
    update(requestId, { state: "checking" });
    const result = await client.requestStatus(current.id, requestId);
    if (!alive.current || chat.current?.id !== current.id) return;
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "error") {
      // A missing request was never recorded, so it is safe to send again.
      if (result.error.code === "not_found") update(requestId, { state: "failed", error: null });
      else update(requestId, { state: "unknown", error: result.error });
      return;
    }
    const { status, result: data } = result.data;
    if (status === "committed" && data) accept(requestId, data);
    else if (status === "processing") update(requestId, { state: "processing", error: null });
    else if (status === "failed" || status === "interrupted") update(requestId, { state: "failed", error: null });
    else update(requestId, { state: "unknown", error: null });
  }, [accept, client, onSignedOut, update]);

  const run = useCallback(async (turn: Turn) => {
    const current = chat.current;
    if (!current) return;
    // Progress is opened here, once per send (not in an effect), and closed with the turn.
    const progress = new AbortController();
    const live = () => alive.current && chat.current?.id === current.id && !progress.signal.aborted;
    void client.followProgress(current.id, turn.requestId, (stage) => {
      if (live()) update(turn.requestId, { stage });
    }, progress.signal).then((ended) => {
      // A stream that broke mid-turn must not leave a stale stage on screen.
      if (!ended && live()) update(turn.requestId, { stage: null });
    });
    let result: CallResult<TurnData>;
    try {
      result = await client.sendTurn(current.id, turn.body);
    } finally {
      progress.abort();
    }
    if (!alive.current || chat.current?.id !== current.id) return;
    update(turn.requestId, { stage: null });
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "ok") {
      if (result.data.session_id !== current.id || result.data.mode !== "saved") { update(turn.requestId, { state: "unknown", error: null }); return; }
      accept(turn.requestId, result.data);
      return;
    }
    const { error } = result;
    if (error.commit_state === "unknown" || error.code === "request_in_progress" || error.code === "deadline_exceeded") {
      await checkStatus(turn.requestId);
    } else if (error.commit_state === "not_committed" || error.retryable || error.code === "model_failure" || error.code === "source_unavailable") {
      update(turn.requestId, { state: "failed", error });
    } else {
      refusal(turn.requestId, error);
    }
  }, [accept, checkStatus, client, onSignedOut, refusal, update]);

  const busy = turns.some((turn) => PENDING.includes(turn.state));
  const unresolved = turns.some((turn) => UNRESOLVED.includes(turn.state) && !PENDING.includes(turn.state));
  const blockedReason = stale
    ? "This chat changed somewhere else. Start a new chat to continue."
    : unresolved ? "Check the status of your last question before you ask another." : null;

  const send = useCallback(async (message: string) => {
    if (busy || blockedReason) return false;
    if (!chat.current) {
      createId.current ??= newId();
      const created = await client.createChat(createId.current);
      if (!alive.current) return false;
      if (created.kind === "signed_out") { onSignedOut(); return false; }
      if (created.kind === "error") { setCreateError(created.error); return false; }
      setCreateError(null);
      chat.current = created.data;
    }
    const requestId = newId();
    const turn: Turn = {
      requestId, message, state: "sending", saved: false, result: null, error: null, stage: null,
      body: { request_id: requestId, expected_version: chat.current.version, message },
    };
    setTurns((list) => [...list, turn]);
    void run(turn);
    return true;
  }, [blockedReason, busy, client, newId, onSignedOut, run]);

  const retry = useCallback(async (requestId: string) => {
    const turn = turns.find((item) => item.requestId === requestId);
    if (!turn || turn.state !== "failed" || busy) return;
    update(requestId, { state: "sending", error: null, stage: null });
    await run(turn); // identical request ID and body
  }, [busy, run, turns, update]);

  return { turns, busy, blockedReason, createError, send, checkStatus, retry };
}
