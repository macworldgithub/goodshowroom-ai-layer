/**
 * One contract-checked browser call to the Next.js `/api/v1` proxy. Every
 * request and response is checked against the API contract. A write first
 * reads a CSRF token, which lives only in memory for that one call.
 */
import { parseApiContract, type ContractName, type components } from "./api-contracts";

type Schemas = components["schemas"];
export type ApiError = Schemas["ApiError"];
type Fetch = typeof fetch;

export type CallResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "signed_out" }
  | { kind: "error"; error: ApiError };

const SIGNED_OUT = new Set<ApiError["code"]>(["authentication_required", "session_expired"]);
export const UNAVAILABLE: ApiError = { code: "source_unavailable", message: "The data source is unavailable.", retryable: false, commit_state: null };
/** A write that may have reached the server but gave no readable answer. Its save state is unknown. */
export const OUTCOME_UNKNOWN: ApiError = { code: "deadline_exceeded", message: "The request timed out. Check its status before retrying.", retryable: false, commit_state: "unknown" };
export const INVALID: ApiError = { code: "invalid_request", message: "The request is invalid.", retryable: false, commit_state: null };
/** Plain text for a failed read. Reads change nothing, so a timeout needs no status check. */
export function loadErrorText(error: ApiError): string {
  if (error.code === "deadline_exceeded") return "The server took too long to answer. Try again.";
  if (error.code === "source_unavailable") return "The server could not be reached. Try again.";
  if (error.code === "rate_limited") return "Too many requests in a short time. Wait a moment, then try again.";
  return error.message;
}
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function errorOf(raw: string, status: number, fallback: ApiError): ApiError {
  try { return parseApiContract("ErrorEnvelope", raw, status).error; } catch { return fallback; }
}

export async function apiCall<T>(fetchImpl: Fetch, method: string, path: string, success: ContractName, body?: unknown, request?: ContractName): Promise<CallResult<T>> {
  const write = method !== "GET";
  let sent = false;
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    let payload: string | undefined;
    if (write) {
      if (body !== undefined) {
        payload = JSON.stringify(body);
        // Refuse to send a body the contract would reject.
        if (request) parseApiContract(request, payload);
        headers["content-type"] = "application/json";
      }
      const token = await fetchImpl("/api/v1/csrf", { credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" } });
      const tokenRaw = await token.text();
      if (!token.ok) {
        const error = errorOf(tokenRaw, token.status, UNAVAILABLE);
        return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
      }
      const csrf = (JSON.parse(tokenRaw) as { data?: { csrf_token?: unknown } }).data?.csrf_token;
      if (typeof csrf !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(csrf)) return { kind: "error", error: UNAVAILABLE };
      headers["x-csrf-token"] = csrf;
    }
    sent = true;
    const response = await fetchImpl(path, { method, credentials: "same-origin", cache: "no-store", headers, body: payload });
    const raw = await response.text();
    // After a write was sent, an unreadable answer never means "not saved".
    const fallback = write ? OUTCOME_UNKNOWN : UNAVAILABLE;
    if (response.ok) {
      try {
        const envelope = parseApiContract(success, raw, response.status) as unknown as { data: T };
        return { kind: "ok", data: envelope.data };
      } catch { return { kind: "error", error: fallback }; }
    }
    const error = errorOf(raw, response.status, fallback);
    return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
  } catch {
    return { kind: "error", error: write && sent ? OUTCOME_UNKNOWN : UNAVAILABLE };
  }
}
