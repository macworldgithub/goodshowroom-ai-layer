/**
 * Browser calls for role and employee-access management. Every request and
 * response is checked against the API contract. The CSRF token lives only in
 * memory for one write. The server decides every permission; this file never does.
 */
import { parseApiContract, type ContractName, type components } from "./api-contracts";

type Schemas = components["schemas"];
export type ApiError = Schemas["ApiError"];
export type ScopeGrant = Schemas["AdminScopeGrant"];
export type ChoiceScope = Schemas["AdminChoiceScope"];
export type AdminOptions = Schemas["AdminOptionsData"];
export type RoleItem = Schemas["AdminRoleItem"];
export type RolePage = Schemas["AdminRolePage"];
export type UserItem = Schemas["AdminUserItem"];
export type UserPage = Schemas["AdminUserPage"];
export type Capability = RoleItem["capabilities"][number];
export type RoleWrite = Schemas["AdminRoleCreateRequest"];
export type RoleUpdate = Schemas["AdminRoleUpdateRequest"];
export type UserAccessUpdate = Schemas["AdminUserAccessUpdateRequest"];
export type RequestItem = Schemas["AdminRequestItem"];
export type RequestPage = Schemas["AdminRequestPage"];
export type Decision = Schemas["AdminDecisionRequest"];
export type Preapproval = Schemas["AdminPreapprovalRequest"];
export type MutationResult = Schemas["AdminMutationData"];
type Fetch = typeof fetch;

export type CallResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "signed_out" }
  | { kind: "error"; error: ApiError };

const SIGNED_OUT = new Set<ApiError["code"]>(["authentication_required", "session_expired"]);
const UNAVAILABLE: ApiError = { code: "source_unavailable", message: "The data source is unavailable.", retryable: false, commit_state: null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function errorOf(raw: string, status: number): ApiError {
  try { return parseApiContract("ErrorEnvelope", raw, status).error; } catch { return UNAVAILABLE; }
}

async function call<T>(fetchImpl: Fetch, method: string, path: string, success: ContractName, body?: unknown, request?: ContractName): Promise<CallResult<T>> {
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    let payload: string | undefined;
    if (method !== "GET") {
      if (body !== undefined) {
        payload = JSON.stringify(body);
        // Refuse to send a body the contract would reject.
        if (request) parseApiContract(request, payload);
        headers["content-type"] = "application/json";
      }
      const token = await fetchImpl("/api/v1/csrf", { credentials: "same-origin", cache: "no-store", headers: { accept: "application/json" } });
      const tokenRaw = await token.text();
      if (!token.ok) {
        const error = errorOf(tokenRaw, token.status);
        return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
      }
      const csrf = (JSON.parse(tokenRaw) as { data?: { csrf_token?: unknown } }).data?.csrf_token;
      if (typeof csrf !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(csrf)) return { kind: "error", error: UNAVAILABLE };
      headers["x-csrf-token"] = csrf;
    }
    const response = await fetchImpl(path, { method, credentials: "same-origin", cache: "no-store", headers, body: payload });
    const raw = await response.text();
    if (response.ok) {
      const envelope = parseApiContract(success, raw, response.status) as unknown as { data: T };
      return { kind: "ok", data: envelope.data };
    }
    const error = errorOf(raw, response.status);
    return SIGNED_OUT.has(error.code) ? { kind: "signed_out" } : { kind: "error", error };
  } catch {
    return { kind: "error", error: UNAVAILABLE };
  }
}

function page(base: string, cursor: string | null, extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ page_size: "50", ...extra });
  if (cursor) query.set("cursor", cursor);
  return `${base}?${query.toString()}`;
}

const INVALID: CallResult<never> = { kind: "error", error: { code: "invalid_request", message: "The request is invalid.", retryable: false, commit_state: null } };

export function createAdminClient(fetchImpl: Fetch = fetch) {
  return {
    options: () => call<AdminOptions>(fetchImpl, "GET", "/api/v1/admin/access-options", "AdminOptionsEnvelope"),
    roles: (cursor: string | null = null) => call<RolePage>(fetchImpl, "GET", page("/api/v1/admin/roles", cursor), "AdminRolePageEnvelope"),
    users: (cursor: string | null = null, status?: UserItem["approval_status"]) =>
      call<UserPage>(fetchImpl, "GET", page("/api/v1/admin/users", cursor, status ? { approval_status: status } : {}), "AdminUserPageEnvelope"),
    createRole: (body: RoleWrite) => call<Schemas["AdminRoleMutationData"]>(fetchImpl, "POST", "/api/v1/admin/roles", "AdminRoleMutationEnvelope", body, "AdminRoleCreateRequest"),
    updateRole: async (id: string, body: RoleUpdate) => !UUID.test(id) ? INVALID
      : call<Schemas["AdminRoleMutationData"]>(fetchImpl, "PATCH", `/api/v1/admin/roles/${id}`, "AdminRoleMutationEnvelope", body, "AdminRoleUpdateRequest"),
    updateUserAccess: async (id: string, body: UserAccessUpdate) => !UUID.test(id) ? INVALID
      : call<Schemas["AdminUserAccessMutationData"]>(fetchImpl, "PATCH", `/api/v1/admin/users/${id}/access`, "AdminUserAccessMutationEnvelope", body, "AdminUserAccessUpdateRequest"),
    requests: (cursor: string | null = null, status: RequestItem["status"] = "pending") =>
      call<RequestPage>(fetchImpl, "GET", page("/api/v1/admin/access-requests", cursor, { status }), "AdminRequestPageEnvelope"),
    decide: async (id: string, body: Decision) => !UUID.test(id) ? INVALID
      : call<MutationResult>(fetchImpl, "POST", `/api/v1/admin/access-requests/${id}/decision`, "AdminMutationEnvelope", body, "AdminDecisionRequest"),
    preapprove: (body: Preapproval) => call<MutationResult>(fetchImpl, "POST", "/api/v1/admin/preapprovals", "AdminMutationEnvelope", body, "AdminPreapprovalRequest"),
    revokePreapproval: async (id: string, expectedPolicyVersion: number) => !UUID.test(id) ? INVALID
      : call<MutationResult>(fetchImpl, "POST", `/api/v1/admin/preapprovals/${id}/revoke`, "AdminMutationEnvelope", { expected_policy_version: expectedPolicyVersion }, "AdminRevokeRequest"),
  };
}
export type AdminClient = ReturnType<typeof createAdminClient>;
