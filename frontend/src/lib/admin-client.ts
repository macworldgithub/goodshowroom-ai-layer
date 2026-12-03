/**
 * Browser calls for role and employee-access management. Every request and
 * response is checked against the API contract. The CSRF token lives only in
 * memory for one write. The server decides every permission; this file never does.
 */
import { apiCall, INVALID as INVALID_ERROR, UUID } from "./api-call";
import type { components } from "./api-contracts";

type Schemas = components["schemas"];
export type { ApiError } from "./api-call";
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
export type MappingWrite = Schemas["AdminMappingRequest"];
export type MappingResult = Schemas["AdminMappingData"];
export type SettingsData = Schemas["AdminSettingsData"];
export type SettingsWrite = Schemas["AdminSettingsRequest"];
export type SiteSetting = Schemas["AdminSiteSetting"];
export type OptionsQuery = { dataset: "byd-leads-new" | "byd-panel"; site: string; staff_name?: string };
type Fetch = typeof fetch;

export type { CallResult } from "./api-call";

const call = apiCall;

function page(base: string, cursor: string | null, extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ page_size: "50", ...extra });
  if (cursor) query.set("cursor", cursor);
  return `${base}?${query.toString()}`;
}

const INVALID = { kind: "error" as const, error: INVALID_ERROR };

export function createAdminClient(fetchImpl: Fetch = fetch) {
  return {
    options: (query?: OptionsQuery) => call<AdminOptions>(fetchImpl, "GET", query ? `/api/v1/admin/access-options?${new URLSearchParams(query)}` : "/api/v1/admin/access-options", "AdminOptionsEnvelope"),
    mapStaff: async (userId: string, dataset: OptionsQuery["dataset"], body: MappingWrite) => !UUID.test(userId) ? INVALID
      : call<MappingResult>(fetchImpl, "PUT", `/api/v1/admin/users/${userId}/identity-mappings/${dataset}`, "AdminMappingEnvelope", body, "AdminMappingRequest"),
    settings: () => call<SettingsData>(fetchImpl, "GET", "/api/v1/admin/settings", "AdminSettingsEnvelope"),
    saveSettings: (body: SettingsWrite) => call<SettingsData>(fetchImpl, "PATCH", "/api/v1/admin/settings", "AdminSettingsEnvelope", body, "AdminSettingsRequest"),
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
