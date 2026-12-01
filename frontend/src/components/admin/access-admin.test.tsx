import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createAdminClient, type AdminClient, type AdminOptions, type ApiError, type CallResult, type RoleItem, type ScopeGrant, type UserItem } from "../../lib/admin-client";
import { AccessAdmin, explainError } from "./access-admin";
import { AdminGate } from "./admin-gate";
import { GrantEditor } from "./grant-editor";
import { choicesFor, emptyGrant, grantProblems, narrowToRole } from "./grant-rules";

const RID = "8a7f6c1e-1d2b-4c3d-9e8f-0a1b2c3d4e5f";
const ROLE = "0aa1704a-7519-4500-8d91-cdaa08572dcb";
const ROLE2 = "1aa1704a-7519-4500-8d91-cdaa08572dcb";
const USER = "2aa1704a-7519-4500-8d91-cdaa08572dcb";

const options: AdminOptions = {
  policy_version: 7, staff_available: false, staff: [], records: [],
  scopes: [
    { dataset: "byd-leads-new", sites: ["north", "south"], fields: ["status", "source"], metrics: ["total_leads"], tools: [], record_mode: "all_permitted" },
    { dataset: "byd-leads-new", sites: ["north"], fields: ["status"], metrics: [], tools: [], record_mode: "assigned" },
  ],
};
const fullGrant: ScopeGrant = { dataset: "byd-leads-new", sites: ["north", "south"], record_mode: "all_permitted", selected_records: [], fields: ["status", "source"], metrics: ["total_leads"], tools: [] };
const role = (patch: Partial<RoleItem> = {}): RoleItem => ({ id: ROLE, name_key: "sales", active: true, version: 3, capabilities: ["chat"], grants: [fullGrant], ...patch });
const user = (patch: Partial<UserItem> = {}): UserItem => ({ id: USER, email: "person@example.test", display_name: null, approval_status: "approved", version: 5, role_id: ROLE, scope_limit: [{ ...fullGrant, sites: ["north"] }], ...patch });
const ok = <T,>(data: T): CallResult<T> => ({ kind: "ok", data });
const err = (code: ApiError["code"], message = "x"): CallResult<never> => ({ kind: "error", error: { code, message, retryable: false, commit_state: null } });

function fakeClient(overrides: Partial<AdminClient> = {}): AdminClient {
  return {
    options: vi.fn(async () => ok(options)),
    roles: vi.fn(async () => ok({ items: [role(), role({ id: ROLE2, name_key: "old", active: false, grants: [] })], next_cursor: null, policy_version: 7 })),
    users: vi.fn(async () => ok({ items: [user()], next_cursor: "abc", policy_version: 7 })),
    createRole: vi.fn(async () => ok({ id: ROLE2, version: 0, policy_version: 8 })),
    updateRole: vi.fn(async () => ok({ id: ROLE, version: 4, policy_version: 8 })),
    updateUserAccess: vi.fn(async () => ok({ id: USER, approval_status: "approved" as const, version: 6, policy_version: 8 })),
    requests: vi.fn(async () => ok({ items: [], next_cursor: null, policy_version: 7 })),
    decide: vi.fn(async () => ok({ id: USER, status: "approved" as const, policy_version: 8 })),
    preapprove: vi.fn(async () => ok({ id: USER, status: "pending" as const, policy_version: 8 })),
    revokePreapproval: vi.fn(async () => ok({ id: USER, status: "revoked" as const, policy_version: 9 })),
    ...overrides,
  };
}

async function mount(client = fakeClient(), tab: "Roles" | "Requests" = "Roles") {
  const onSignedOut = vi.fn();
  await act(async () => { render(<AccessAdmin client={client} onSignedOut={onSignedOut} />); });
  if (tab === "Roles") await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "Roles" })); });
  return { client, onSignedOut };
}
const click = async (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("grant rules", () => {
  it("offers only server choices and starts empty", () => {
    const choices = choicesFor(options.scopes, "byd-leads-new");
    expect(choices).toEqual({ sites: ["north", "south"], fields: ["source", "status"], metrics: ["total_leads"], tools: [], modes: ["all_permitted", "assigned"] });
    expect(choicesFor(options.scopes, "byd-panel").sites).toEqual([]);
    const grant = emptyGrant("byd-leads-new", choices);
    expect(grant.sites).toEqual([]);
    expect(grantProblems([grant], options.scopes)).toEqual(["Grant 1: choose at least one site.", "Grant 1: choose at least one field."]);
  });

  it.each([
    [{ dataset: "byd-panel" as const }, "not available to you"],
    [{ sites: ["east"] }, "outside your authority"],
    [{ fields: ["secret"] }, "outside your authority"],
    [{ record_mode: "selected" as const }, "selected-record grants"],
  ])("blocks %o", (patch, text) => {
    expect(grantProblems([{ ...fullGrant, ...patch }], options.scopes).join(" ")).toContain(text);
  });

  it("accepts a grant inside the options", () => {
    expect(grantProblems([fullGrant], options.scopes)).toEqual([]);
  });

  it("narrows an employee to the role and drops what the server does not offer", () => {
    const narrowed = narrowToRole(options.scopes, [{ ...fullGrant, sites: ["north", "east"], fields: ["status", "secret"] }]);
    expect(narrowed).toEqual([{ dataset: "byd-leads-new", record_mode: "all_permitted", sites: ["north"], fields: ["status"], metrics: ["total_leads"], tools: [] }]);
    expect(narrowToRole(options.scopes, [])).toEqual([]);
  });
});

describe("GrantEditor", () => {
  it("adds an empty grant, toggles choices, and has no free-text input", () => {
    const onChange = vi.fn();
    const { rerender, container } = render(<GrantEditor legend="Access" options={options.scopes} value={[]} onChange={onChange} />);
    expect(screen.getByText("No data access. Add a grant to give access.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add grant" }));
    const added = onChange.mock.calls[0][0][0] as ScopeGrant;
    expect(added.sites).toEqual([]);
    rerender(<GrantEditor legend="Access" options={options.scopes} value={[added]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "south" }));
    expect((onChange.mock.calls.at(-1)![0] as ScopeGrant[])[0].sites).toEqual(["south"]);
    expect(container.querySelector("input[type=text], textarea")).toBeNull();
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["BYD leads"]);
  });
});

describe("explainError", () => {
  it("explains refused writes without guessing one rule", () => {
    expect(explainError({ code: "access_denied", message: "x", retryable: false, commit_state: null })).toMatch(/your own account or role.*last active administrator.*more access than you have/);
    expect(explainError({ code: "version_conflict", message: "x", retryable: false, commit_state: null })).toMatch(/latest values were loaded/);
  });
});

describe("AccessAdmin roles", () => {
  it("lists roles with plain-text grants", async () => {
    await mount();
    expect(screen.getByText("sales")).toBeTruthy();
    expect(screen.getByText("Inactive")).toBeTruthy();
    expect(screen.getAllByText(/BYD leads: sites north, south/).length).toBeGreaterThan(0);
  });

  it("requires review, then saves with versions and shows success only after the server confirms", async () => {
    let resolve!: (value: CallResult<{ id: string; version: number; policy_version: number }>) => void;
    const client = fakeClient({ updateRole: vi.fn(() => new Promise<CallResult<{ id: string; version: number; policy_version: number }>>((done) => { resolve = done; })) });
    await mount(client);
    await click("Edit sales");
    await click("Review changes");
    expect(screen.getByText(/This role is the maximum/)).toBeTruthy();
    await click("Confirm and save");
    expect(screen.queryByText("Saved")).toBeNull();
    expect(client.updateRole).toHaveBeenCalledWith(ROLE, expect.objectContaining({ expected_version: 3, expected_policy_version: 7, name_key: "sales" }));
    await act(async () => resolve(ok({ id: ROLE, version: 4, policy_version: 8 })));
    expect(screen.getByText("Role sales was saved by the server.")).toBeTruthy();
  });

  it("warns before deactivating a role", async () => {
    await mount();
    await click("Edit sales");
    fireEvent.click(screen.getByRole("checkbox", { name: "Active" }));
    await click("Review changes");
    expect(screen.getByText(/removes its access from everyone/)).toBeTruthy();
  });

  it("blocks an invalid name and an empty grant", async () => {
    await mount();
    await click("New role");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bad Name" } });
    await click("Add grant");
    expect(screen.getByRole("alert").textContent).toMatch(/lowercase letters.*choose at least one site/);
    expect((screen.getByRole("button", { name: "Review changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("reloads the current role on a version conflict instead of overwriting", async () => {
    const roles = vi.fn()
      .mockResolvedValueOnce(ok({ items: [role()], next_cursor: null, policy_version: 7 }))
      .mockResolvedValue(ok({ items: [role({ version: 9, capabilities: ["chat", "review_saved_chats"] })], next_cursor: null, policy_version: 8 }));
    const client = fakeClient({ roles, updateRole: vi.fn(async () => err("version_conflict")) });
    await mount(client);
    await click("Edit sales");
    fireEvent.click(screen.getByRole("checkbox", { name: "Manage settings" }));
    await click("Review changes");
    await click("Confirm and save");
    expect(screen.getByText("Not saved")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Manage settings" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "Review saved chats" }) as HTMLInputElement).checked).toBe(true);
    await click("Review changes");
    await click("Confirm and save");
    expect(client.updateRole).toHaveBeenLastCalledWith(ROLE, expect.objectContaining({ expected_version: 9, expected_policy_version: 8 }));
  });

  it("shows the last-admin and self-change explanation when refused", async () => {
    await mount(fakeClient({ updateRole: vi.fn(async () => err("access_denied")) }));
    await click("Edit sales");
    await click("Review changes");
    await click("Confirm and save");
    expect(screen.getByRole("alert").textContent).toMatch(/last active administrator/);
    expect(screen.getByRole("region", { name: "Edit role" })).toBeTruthy(); // the draft stays for correction
  });
});

describe("AccessAdmin people", () => {
  const people = async (client = fakeClient()) => { const result = await mount(client); await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "People" })); }); return result; };

  it("narrows a person to the role maximum and saves an approval", async () => {
    const { client } = await people();
    await click("Edit access for person@example.test");
    expect(screen.getByText("Role maximum")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "east" })).toBeNull();
    await click("Review changes");
    expect(screen.getByText(/This person gets only/)).toBeTruthy();
    await click("Confirm and save");
    expect(client.updateUserAccess).toHaveBeenCalledWith(USER, expect.objectContaining({ approval_status: "approved", role_id: ROLE, expected_version: 5, expected_policy_version: 7 }));
  });

  it("confirms revocation before sending it", async () => {
    const { client } = await people();
    await click("Edit access for person@example.test");
    await click("Revoke access");
    expect(screen.getByText("Revoke all access?")).toBeTruthy();
    expect(client.updateUserAccess).not.toHaveBeenCalled();
    await click("Confirm revoke");
    expect(client.updateUserAccess).toHaveBeenCalledWith(USER, { approval_status: "revoked", role_id: null, scope_limit: [], expected_version: 5, expected_policy_version: 7 });
  });

  it("requires a role and a grant and notes the staff mapping", async () => {
    const assignedGrant: ScopeGrant = { ...fullGrant, sites: ["north"], fields: ["status"], metrics: [], record_mode: "assigned" };
    await people(fakeClient({
      roles: vi.fn(async () => ok({ items: [role({ grants: [fullGrant, assignedGrant] }), role({ id: ROLE2, name_key: "old", active: false, grants: [] })], next_cursor: null, policy_version: 7 })),
      users: vi.fn(async () => ok({ items: [user({ approval_status: "pending", role_id: null, scope_limit: [] })], next_cursor: null, policy_version: 7 })),
    }));
    await click("Edit access for person@example.test");
    expect(screen.getByRole("alert").textContent).toContain("Choose an active role.");
    expect(screen.queryByRole("button", { name: "Revoke access" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: ROLE } });
    expect(screen.queryByRole("option", { name: "old" })).toBeNull(); // inactive roles are not offered
    expect(screen.getByRole("alert").textContent).toContain("Add at least one grant");
    await click("Add grant");
    await act(async () => { fireEvent.click(screen.getByRole("radio", { name: /assigned/ })); });
    expect(document.body.textContent).toContain("Assigned records need a staff mapping for this person.");
  });

  it("pages with the server cursor and refilters by status", async () => {
    const { client } = await people();
    await click("Next page");
    expect(client.users).toHaveBeenLastCalledWith("abc", "approved");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "pending" } });
    await act(async () => {});
    expect(client.users).toHaveBeenLastCalledWith(null, "pending");
    // Paging and filtering stay within the backend's admin request limit.
    expect(client.options).toHaveBeenCalledTimes(1);
    expect(client.roles).toHaveBeenCalledTimes(1);
  });

  it("returns to sign-in on session loss", async () => {
    const { onSignedOut } = await mount(fakeClient({ roles: vi.fn(async () => ({ kind: "signed_out" as const })) }));
    expect(onSignedOut).toHaveBeenCalled();
  });
});

describe("AdminGate", () => {
  const access = (capabilities: Array<"chat" | "manage_access">) => async () => ({ kind: "access" as const, access: { access_status: "approved" as const, role: "r", capabilities, scope_choices: [] } });
  it("refuses a person without manage_access", async () => {
    await act(async () => { render(<AdminGate dependencies={{ load: access(["chat"]), client: fakeClient() }} />); });
    expect(screen.getByRole("alert").textContent).toBe("You do not have permission to manage access.");
  });
  it("opens settings with manage_access", async () => {
    await act(async () => { render(<AdminGate dependencies={{ load: access(["manage_access"]), client: fakeClient() }} />); });
    expect(screen.getByRole("heading", { name: "Access settings" })).toBeTruthy();
    expect(within(screen.getByRole("tablist")).getAllByRole("tab")).toHaveLength(4);
  });
});

describe("admin client", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  it("sends CSRF and checks the body before PATCH", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = (async (path: string, init?: RequestInit) => {
      calls.push([path, init]);
      if (path === "/api/v1/csrf") return json({ schema_version: 1, request_id: RID, data: { csrf_token: "abcdefghijklmnopqrstuvwxyz012345" } });
      return json({ schema_version: 1, request_id: RID, data: { id: USER, approval_status: "revoked", version: 6, policy_version: 8 } });
    }) as typeof fetch;
    const client = createAdminClient(fetchImpl);
    const result = await client.updateUserAccess(USER, { approval_status: "revoked", role_id: null, scope_limit: [], expected_version: 5, expected_policy_version: 7 });
    expect(result.kind).toBe("ok");
    expect(calls[1][0]).toBe(`/api/v1/admin/users/${USER}/access`);
    expect((calls[1][1]?.headers as Record<string, string>)["x-csrf-token"]).toBe("abcdefghijklmnopqrstuvwxyz012345");
    // An approval without scope breaks the contract, so nothing is sent.
    calls.length = 0;
    const bad = await client.updateUserAccess(USER, { approval_status: "approved", role_id: ROLE, scope_limit: [], expected_version: 5, expected_policy_version: 7 });
    expect(bad.kind).toBe("error");
    expect(calls).toHaveLength(0);
  });
  it("builds bounded list queries and refuses a bad id", async () => {
    const fetchImpl = vi.fn(async () => json({ schema_version: 1, request_id: RID, data: { items: [], next_cursor: null, policy_version: 1 } }));
    await createAdminClient(fetchImpl).users("cur", "pending");
    expect(fetchImpl).toHaveBeenCalledWith("/api/v1/admin/users?page_size=50&approval_status=pending&cursor=cur", expect.anything());
    expect((await createAdminClient(fetchImpl).updateRole("../x", { name_key: "a", active: true, capabilities: [], grants: [], expected_version: 0, expected_policy_version: 0 })).kind).toBe("error");
  });
});
