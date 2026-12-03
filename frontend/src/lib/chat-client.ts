/**
 * Saved-chat browser calls: create an owned chat, send one turn and read a
 * turn's request status. History, model settings and calculations stay on the server.
 */
import { apiCall, INVALID, UUID, type CallResult } from "./api-call";
import type { components } from "./api-contracts";

type Schemas = components["schemas"];
export type SavedChat = Schemas["SavedChatData"];
export type TurnData = Schemas["ChatTurnData"];
export type RequestStatus = Schemas["SavedRequestData"];
export type TurnBody = Schemas["TurnRequest"];
type Fetch = typeof fetch;

const invalid = { kind: "error" as const, error: INVALID };

export const STAGES = ["received", "checking_access", "reading_data", "checking_answer", "saving"] as const;
export type Stage = (typeof STAGES)[number];
const LF = String.fromCharCode(10);

/**
 * Follow a saved turn's display-only progress. Calls `onStage` for each known
 * stage in order. Resolves `true` only when the server sent `end`; any other
 * stop resolves `false`. Progress never decides a result.
 */
export async function followProgress(fetchImpl: Fetch, chatId: string, requestId: string, onStage: (stage: Stage) => void, signal: AbortSignal): Promise<boolean> {
  if (!UUID.test(chatId) || !UUID.test(requestId)) return false;
  try {
    const response = await fetchImpl(`/api/v1/saved-chats/${chatId}/requests/${requestId}/events`, {
      credentials: "same-origin", cache: "no-store", headers: { accept: "text/event-stream" }, signal,
    });
    if (!response.ok || !response.body || !(response.headers.get("content-type") ?? "").startsWith("text/event-stream")) return false;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let last = -1;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return false;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 16_384) return false;
      let split: number;
      while ((split = buffer.indexOf(LF + LF)) >= 0) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        if (/^event: end$/m.test(block)) return true;
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!/^event: stage$/m.test(block) || !data) continue;
        let stage: unknown;
        try { stage = (JSON.parse(data) as { stage?: unknown }).stage; } catch { continue; }
        const index = STAGES.indexOf(stage as Stage);
        // Stages only move forward; a repeat or step back is ignored.
        if (index > last) { last = index; onStage(STAGES[index]); }
      }
    }
  } catch {
    // Aborted or failed: the caller shows "Preparing your answer." again.
    return false;
  }
}

export function createChatClient(fetchImpl: Fetch = fetch) {
  return {
    followProgress: (chatId: string, requestId: string, onStage: (stage: Stage) => void, signal: AbortSignal) =>
      followProgress(fetchImpl, chatId, requestId, onStage, signal),
    createChat: (requestId: string): Promise<CallResult<SavedChat>> =>
      apiCall(fetchImpl, "POST", "/api/v1/saved-chats", "SavedChatEnvelope", { request_id: requestId }, "CreateChatRequest"),
    sendTurn: async (chatId: string, body: TurnBody): Promise<CallResult<TurnData>> => !UUID.test(chatId) ? invalid
      : apiCall(fetchImpl, "POST", `/api/v1/saved-chats/${chatId}/turns`, "ChatResultEnvelope", body, "TurnRequest"),
    requestStatus: async (chatId: string, requestId: string): Promise<CallResult<RequestStatus>> => !UUID.test(chatId) || !UUID.test(requestId) ? invalid
      : apiCall(fetchImpl, "GET", `/api/v1/saved-chats/${chatId}/requests/${requestId}`, "SavedRequestEnvelope"),
  };
}
export type ChatClient = ReturnType<typeof createChatClient>;
