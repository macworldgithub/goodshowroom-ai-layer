import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createAdminClient, type AdminClient, type AdminOptions, type ApiError, type CallResult, type RequestItem, type RoleItem, type ScopeGrant } from "../../lib/admin-client";
import { expiryToIso, PreapprovalPanel, RequestsPanel } from "./access-requests";

const RID = "8a7f6c1e-1d2b-4c3d-9e8f-0a1b2c3d4e5f";
const ROLE = "0aa1704a-7519-4500-8d91-cdaa08572dcb";
const REQ = "3aa1704a-7519-4500-8d91-cdaa08572dcb";
const PRE = "4aa1704a-7519-4500-8d91-cdaa08572dcb";
const options: AdminOptions = { policy_version: 7, staff_available: false, staff: [], records: [],
  scopes: [{ dataset: "byd-leads-new", sites: ["north"], fields: ["status"], metrics: [], tools: [], record_mode: "all_permitted" }] };
const grant: ScopeGrant = { dataset: "byd-leads-new", sites: ["north"], record_mode: "all_permitted", selected_records: [], fields: ["status"], metrics: [], tools: [] };
const roles: RoleItem[] = [
  { id: ROLE, name_key: "sales", active: true, version: 1, capabilities: ["chat"], grants: [grant] },
  { id: "5aa1704a-7519-4500-8d91-cdaa08572dcb", name_key: "retired", active: false, version: 1, capabilities: [], grants: [grant] },
];
const request = (status: RequestItem["status"] = "pending"): RequestItem => ({ id: REQ, user_id: RID, email: "new@example.test", status, created_at: "2026-11-30T01:00:00Z" });
const ok = <T,>(data: T): CallResult<T> => ({ kind: "ok", data });
const fail = (code: ApiError["code"], commit_state: ApiError["commit_state"] = null): CallResult<never> => ({ kind: "error", error: { code, message: "x", retryable: false, commit_state } });

function client(overrides: Partial<AdminClient> = {}): AdminClient {
  const none = vi.fn();
  return {
    options: none, roles: none, users: none, createRole: none, updateRole: none, updateUserAccess: none,
    requests: vi.fn(async () => ok({ items: [request()], next_cursor: null, policy_version: 7 })),
    decide: vi.fn(async (_id: string, body: { decision: string }) => ok({ id: REQ, status: body.decision === "approve" ? "approved" as const : "rejected" as const, policy_version: 8 })),
    preapprove: vi.fn(async () => ok({ id: PRE, status: "pending" as const, policy_version: 8 })),
    revokePreapproval: vi.fn(async () => ok({ id: PRE, status: "revoked" as const, policy_version: 9 })),
    ...overrides,
  } as AdminClient;
}
const click = async (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

async function requests(c = client()) {
  const onSaved = vi.fn(); const onSignedOut = vi.fn();
  await act(async () => { render(<RequestsPanel client={c} options={options} roles={roles} policyVersion={7} onSignedOut={onSignedOut} onSaved={onSaved} />); });
  return { c, onSaved, onSignedOut };
}
async function chooseRoleAndGrant() {
  fireEvent.change(screen.getByLabelText("Role"), { target: { value: ROLE } });
  await click("Add grant");
  fireEvent.click(screen.getByRole("checkbox", { name: "north" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "status" }));
}

describe("RequestsPanel", () => {
  it("approves only after role, narrowed scope and review, and reports the server result", async () => {
    const { c, onSaved } = await requests();
    await click("Review request from new@example.test");
    expect(screen.getByRole("alert").textContent).toContain("Choose an active role.");
    expect(screen.queryByRole("option", { name: "retired" })).toBeNull();
    await chooseRoleAndGrant();
    await click("Review approval");
    expect(screen.getByText("new@example.test gets only:")).toBeTruthy();
    expect(c.decide).not.toHaveBeenCalled();
    await click("Confirm approval");
    expect(c.decide).toHaveBeenCalledWith(REQ, { decision: "approve", role_id: ROLE, scope_limit: [grant], expected_policy_version: 7 });
    expect(screen.getByText("The server approved the request from new@example.test.")).toBeTruthy();
    expect(onSaved).toHaveBeenCalledWith(8);
    expect(c.requests).toHaveBeenCalledTimes(2); // reloaded after the save
  });

  it("rejects only after confirmation, with no role or scope", async () => {
    const { c } = await requests();
    await click("Review request from new@example.test");
    await click("Reject request");
    expect(screen.getByText("Reject this request?")).toBeTruthy();
    await click("Confirm rejection");
    expect(c.decide).toHaveBeenCalledWith(REQ, { decision: "reject", role_id: null, scope_limit: [], expected_policy_version: 7 });
  });

  it.each([
    ["persistence_failed", "unknown", /Save status unknown/],
    ["persistence_failed", null, /Not saved\. The server could not store the change and its audit record/],
    ["access_denied", null, /last active administrator/],
    ["version_conflict", null, /latest values were loaded/],
  ] as const)("shows %s (%s) without a success notice", async (code, commit, text) => {
    const { c, onSaved } = await requests(client({ decide: vi.fn(async () => fail(code, commit)) }));
    await click("Review request from new@example.test");
    await chooseRoleAndGrant();
    await click("Review approval");
    await click("Confirm approval");
    expect(screen.getByRole("alert").textContent).toMatch(text);
    expect(screen.queryByText("Saved")).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(c.requests).toHaveBeenCalledTimes(2); // stale state reloads
  });

  it("shows decided requests without a review action and filters by status", async () => {
    const c = client({ requests: vi.fn(async () => ok({ items: [request("approved")], next_cursor: null, policy_version: 7 })) });
    await requests(c);
    expect(screen.queryByRole("button", { name: /Review request/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Request status"), { target: { value: "rejected" } });
    await act(async () => {});
    expect(c.requests).toHaveBeenLastCalledWith(null, "rejected");
  });

  it("returns to sign-in on session loss", async () => {
    const { onSignedOut } = await requests(client({ requests: vi.fn(async () => ({ kind: "signed_out" as const })) }));
    expect(onSignedOut).toHaveBeenCalled();
  });
});

async function preapproval(c = client()) {
  const onSaved = vi.fn();
  await act(async () => { render(<PreapprovalPanel client={c} options={options} roles={roles} policyVersion={7} onSignedOut={vi.fn()} onSaved={onSaved} />); });
  return { c, onSaved };
}

describe("PreapprovalPanel", () => {
  it("validates, reviews, saves as pending and lets this session revoke it after confirmation", async () => {
    const { c } = await preapproval();
    expect(screen.getByRole("alert").textContent).toContain("Enter one valid email address.");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " new@example.test " } });
    await chooseRoleAndGrant();
    await click("Review preapproval");
    expect(screen.getByText("The preapproval has no expiry.")).toBeTruthy();
    await click("Confirm preapproval");
    expect(c.preapprove).toHaveBeenCalledWith({ email: "new@example.test", role_id: ROLE, scope_limit: [grant], expires_at: null, expected_policy_version: 7 });
    expect(screen.getByRole("status").textContent).toMatch(/stays pending until that person signs in/);
    await click("Revoke preapproval for new@example.test");
    expect(c.revokePreapproval).not.toHaveBeenCalled();
    await click("Confirm revoke for new@example.test");
    expect(c.revokePreapproval).toHaveBeenCalledWith(PRE, 8);
    expect(screen.getByText("revoked")).toBeTruthy();
  });

  it("explains a duplicate with different settings and keeps the form", async () => {
    await preapproval(client({ preapprove: vi.fn(async () => fail("version_conflict")) }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.test" } });
    await chooseRoleAndGrant();
    await click("Review preapproval");
    await click("Confirm preapproval");
    expect(screen.getByRole("alert").textContent).toMatch(/already exists with different settings/);
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("new@example.test");
    expect(screen.getByText("None yet.")).toBeTruthy();
  });

  it("refuses a past expiry", async () => {
    await preapproval();
    fireEvent.change(screen.getByLabelText(/Expires/), { target: { value: "2000-01-01T10:00" } });
    expect(screen.getByRole("alert").textContent).toContain("future date and time");
  });
});

describe("expiryToIso", () => {
  it("converts local time to UTC and rejects past or bad values", () => {
    expect(expiryToIso("")).toBeNull();
    expect(expiryToIso("2000-01-01T00:00")).toBe("invalid");
    expect(expiryToIso("not a date")).toBe("invalid");
    const iso = expiryToIso("2099-01-01T00:00");
    expect(iso).toMatch(/^2098-12-31T|^2099-01-01T/);
  });
});

describe("admin client requests and preapprovals", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  it("checks the preapproval body before sending", async () => {
    const fetchImpl = vi.fn(async () => json({ schema_version: 1, request_id: RID, data: { csrf_token: "abcdefghijklmnopqrstuvwxyz012345" } }));
    const bad = await createAdminClient(fetchImpl).preapprove({ email: "a@b.co", role_id: ROLE, scope_limit: [], expires_at: null, expected_policy_version: 1 });
    expect(bad.kind).toBe("error");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("posts a revoke with the policy version and lists by status", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = (async (path: string, init?: RequestInit) => {
      calls.push([path, init]);
      if (path === "/api/v1/csrf") return json({ schema_version: 1, request_id: RID, data: { csrf_token: "abcdefghijklmnopqrstuvwxyz012345" } });
      if (path.startsWith("/api/v1/admin/access-requests")) return json({ schema_version: 1, request_id: RID, data: { items: [], next_cursor: null, policy_version: 3 } });
      return json({ schema_version: 1, request_id: RID, data: { id: PRE, status: "revoked", policy_version: 4 } });
    }) as typeof fetch;
    const admin = createAdminClient(fetchImpl);
    expect((await admin.revokePreapproval(PRE, 3)).kind).toBe("ok");
    expect(calls[1][0]).toBe(`/api/v1/admin/preapprovals/${PRE}/revoke`);
    expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ expected_policy_version: 3 });
    await admin.requests(null, "approved");
    expect(calls.at(-1)![0]).toBe("/api/v1/admin/access-requests?page_size=50&status=approved");
    expect((await admin.decide("bad", { decision: "reject", role_id: null, scope_limit: [], expected_policy_version: 1 })).kind).toBe("error");
  });
});
