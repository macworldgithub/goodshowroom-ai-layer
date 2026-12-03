/**
 * Browser calls for the signed-in person's own access. Every response is checked
 * against the API contract. The CSRF token lives only in memory for one request.
 */
import { parseApiContract, type components } from "./api-contracts";

type Schemas = components["schemas"];
export type OwnAccess = Schemas["OwnAccessData"];
export type ApiError = Schemas["ApiError"];
type Fetch = typeof fetch;

export type AccessResult =
  | { kind: "access"; access: OwnAccess }
  | { kind: "signed_out" }
  | { kind: "error"; error: ApiError };

export type RequestResult =
  | { kind: "created" }
  | { kind: "existing" }
  | { kind: "signed_out" }
  | { kind: "rate_limited"; retryAfterSeconds: number | null }
  | { kind: "error"; error: ApiError };

const SIGNED_OUT = new Set<ApiError["code"]>(["authentication_required", "session_expired"]);
const UNAVAILABLE: ApiError = { code: "source_unavailable", message: "The data source is unavailable.", retryable: false, commit_state: null };

/** Read an error body. A body that fails the contract becomes a fixed safe error. */
function errorOf(raw: string, status: number): ApiError {
  try { return parseApiContract("ErrorEnvelope", raw, status).error; } catch { return UNAVAILABLE; }
}

async function send(fetchImpl: Fetch, path: string, init: RequestInit = {}) {
  const response = await fetchImpl(path, { ...init, credentials: "same-origin", cache: "no-store", headers: { accept: "application/json", ...init.headers } });
  return { response, raw: await response.text() };
}

/*
 * Display cache for the person's own access, so screens open at once instead of
 * showing "Checking your access" each time. It holds only the role name,
 * approval status and ability names: no token, no business data. It lives in
 * this tab's sessionStorage, ends with the tab or sign-out, and is refreshed in
 * the background on every page open. The server still checks every request.
 */
const CACHE_KEY = "gsr.access.v1";
const CACHE_MAX_AGE_MS = 15 * 60_000;

export function cachedAccess(now = Date.now()): OwnAccess | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { at, access } = JSON.parse(raw) as { at: number; access: OwnAccess };
    if (typeof at !== "number" || now - at > CACHE_MAX_AGE_MS || now < at) { clearAccessCache(); return null; }
    // Re-check the shape with the contract so a tampered value is dropped.
    return parseApiContract("OwnAccessEnvelope", JSON.stringify({ schema_version: 1, request_id: "00000000-0000-4000-8000-000000000000", data: access })).data;
  } catch { clearAccessCache(); return null; }
}

export function clearAccessCache(): void {
  try { sessionStorage.removeItem(CACHE_KEY); } catch { /* Storage may be blocked. */ }
}

function remember(access: OwnAccess) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), access })); } catch { /* Storage may be blocked. */ }
}

export async function loadOwnAccess(fetchImpl: Fetch = fetch): Promise<AccessResult> {
  try {
    const { response, raw } = await send(fetchImpl, "/api/v1/me");
    if (response.ok) {
      const access = parseApiContract("OwnAccessEnvelope", raw, response.status).data;
      remember(access);
      return { kind: "access", access };
    }
    const error = errorOf(raw, response.status);
    clearAccessCache();
    return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
  } catch {
    return { kind: "error", error: UNAVAILABLE };
  }
}

/** Send one access request. The backend never makes a duplicate: 201 is new, 200 is the existing request. */
export async function requestAccess(fetchImpl: Fetch = fetch): Promise<RequestResult> {
  try {
    const token = await send(fetchImpl, "/api/v1/csrf");
    if (!token.response.ok) {
      const error = errorOf(token.raw, token.response.status);
      return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
    }
    const csrf = (JSON.parse(token.raw) as { data?: { csrf_token?: unknown } }).data?.csrf_token;
    if (typeof csrf !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(csrf)) return { kind: "error", error: UNAVAILABLE };
    const { response, raw } = await send(fetchImpl, "/api/v1/access-requests", { method: "POST", headers: { "x-csrf-token": csrf } });
    if (response.status === 201 || response.status === 200) {
      parseApiContract("OwnRequestEnvelope", raw, response.status);
      return { kind: response.status === 201 ? "created" : "existing" };
    }
    const error = errorOf(raw, response.status);
    if (SIGNED_OUT.has(error.code)) return { kind: "signed_out" };
    if (error.code === "rate_limited") {
      const header = response.headers.get("retry-after");
      return { kind: "rate_limited", retryAfterSeconds: header && /^\d{1,5}$/.test(header) ? Number(header) : null };
    }
    return { kind: "error", error };
  } catch {
    return { kind: "error", error: UNAVAILABLE };
  }
}
