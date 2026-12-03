import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cachedAccess, clearAccessCache, loadOwnAccess, requestAccess, type AccessResult, type OwnAccess, type RequestResult } from "../../lib/access-client";
import { AccessGate } from "./access-gate";
import { WrongSiteScreen, signInErrorText } from "./access-screens";

const RID = "8a7f6c1e-1d2b-4c3d-9e8f-0a1b2c3d4e5f";
const REQ = "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const error = (code: string, message: string, status: number, retryable = false, headers: Record<string, string> = {}) =>
  json({ schema_version: 1, request_id: RID, error: { code, message, retryable, commit_state: null } }, status, headers);
const own = (data: Partial<OwnAccess>) => json({ schema_version: 1, request_id: RID, data: { access_status: "pending", role: null, capabilities: [], scope_choices: [], ...data } });
const csrf = () => json({ schema_version: 1, request_id: RID, data: { csrf_token: "abcdefghijklmnopqrstuvwxyz012345" } });
const created = (status: number) => json({ schema_version: 1, request_id: RID, data: { id: REQ, status: "pending" } }, status);

describe("access client", () => {
  it("keeps a tab-only display cache that expires, is checked and clears on refusal", async () => {
    clearAccessCache();
    await loadOwnAccess(async () => own({ access_status: "approved", role: "admin", capabilities: ["chat"] }));
    expect(cachedAccess()?.capabilities).toEqual(["chat"]);
    expect(cachedAccess(Date.now() + 16 * 60_000)).toBeNull();
    await loadOwnAccess(async () => own({ access_status: "approved", role: "admin", capabilities: ["chat"] }));
    sessionStorage.setItem("gsr.access.v1", JSON.stringify({ at: Date.now(), access: { access_status: "approved", role: "x", capabilities: ["root"], scope_choices: [] } }));
    expect(cachedAccess()).toBeNull();
    await loadOwnAccess(async () => own({ access_status: "approved", role: "admin", capabilities: ["chat"] }));
    await loadOwnAccess(async () => error("authentication_required", "Please sign in.", 401));
    expect(cachedAccess()).toBeNull();
  });

  it("reads own access and checks the contract", async () => {
    const fetchImpl = vi.fn(async () => own({ access_status: "pending" }));
    expect(await loadOwnAccess(fetchImpl)).toEqual({ kind: "access", access: { access_status: "pending", role: null, capabilities: [], scope_choices: [] } });
    expect(fetchImpl).toHaveBeenCalledWith("/api/v1/me", expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
  });

  it("rejects a pending answer that leaks a role or scope", async () => {
    const result = await loadOwnAccess(async () => own({ access_status: "pending", role: "manager" }));
    expect(result.kind).toBe("error");
  });

  it("maps session loss to signed_out and a bad body to a safe error", async () => {
    expect(await loadOwnAccess(async () => error("authentication_required", "Please sign in.", 401))).toEqual({ kind: "signed_out" });
    expect(await loadOwnAccess(async () => error("session_expired", "Your session has expired. Please sign in.", 401))).toEqual({ kind: "signed_out" });
    const bad = await loadOwnAccess(async () => new Response("<html>token=secret</html>", { status: 500 }));
    expect(bad).toEqual({ kind: "error", error: expect.objectContaining({ code: "source_unavailable" }) });
    expect(await loadOwnAccess(async () => { throw new Error("offline"); })).toEqual({ kind: "error", error: expect.objectContaining({ code: "source_unavailable" }) });
  });

  it("sends the CSRF token header with an empty POST and tells created from existing", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = (status: number) => vi.fn(async (path: string, init?: RequestInit) => {
      calls.push([path, init]);
      return path === "/api/v1/csrf" ? csrf() : created(status);
    }) as unknown as typeof fetch;
    expect(await requestAccess(fetchImpl(201))).toEqual({ kind: "created" });
    expect(await requestAccess(fetchImpl(200))).toEqual({ kind: "existing" });
    const [path, init] = calls[1];
    expect(path).toBe("/api/v1/access-requests");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();
    expect((init?.headers as Record<string, string>)["x-csrf-token"]).toBe("abcdefghijklmnopqrstuvwxyz012345");
  });

  it("reports rate limits with a bounded wait and other failures safely", async () => {
    const respond = (response: () => Response) => (async (path: string) => path === "/api/v1/csrf" ? csrf() : response()) as unknown as typeof fetch;
    expect(await requestAccess(respond(() => error("rate_limited", "Too many requests. Please wait before continuing.", 429, true, { "retry-after": "30" })))).toEqual({ kind: "rate_limited", retryAfterSeconds: 30 });
    expect(await requestAccess(respond(() => error("rate_limited", "Too many requests. Please wait before continuing.", 429, true, { "retry-after": "soon" })))).toEqual({ kind: "rate_limited", retryAfterSeconds: null });
    expect(await requestAccess(respond(() => error("access_denied", "You do not have access to this information.", 403)))).toEqual({ kind: "error", error: expect.objectContaining({ code: "access_denied" }) });
    expect(await requestAccess(respond(() => error("authentication_required", "Please sign in.", 401)))).toEqual({ kind: "signed_out" });
  });

  it("does not POST when the CSRF token is missing or malformed", async () => {
    const fetchImpl = vi.fn(async () => json({ schema_version: 1, request_id: RID, data: { csrf_token: "<bad>" } }));
    expect((await requestAccess(fetchImpl)).kind).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("sign-in error text", () => {
  it("uses fixed text and never echoes the raw value", () => {
    expect(signInErrorText(null)).toBeNull();
    expect(signInErrorText("AccessDenied")).toMatch(/cancelled/);
    expect(signInErrorText("hasOwnProperty")).toBe("Sign-in did not finish. Try again.");
    expect(signInErrorText("Anything")).not.toContain("Anything");
  });
});

const approved: OwnAccess = {
  access_status: "approved", role: "sales_manager", capabilities: ["chat"],
  scope_choices: [{ dataset: "byd-leads-new", sites: ["site-north"], fields: ["lead_status"], metrics: [], tools: [], record_mode: "all_permitted" }],
};

async function gate(results: AccessResult[], request?: () => Promise<RequestResult>, extra: { signInError?: string } = {}) {
  const load = vi.fn(async () => results.length > 1 ? results.shift()! : results[0]);
  const startSignIn = vi.fn();
  const endSession = vi.fn(async () => undefined);
  await act(async () => {
    render(<AccessGate signInError={extra.signInError} dependencies={{ load, request: request ?? (async () => ({ kind: "created" })), startSignIn, endSession }} />);
  });
  return { load, startSignIn, endSession };
}

describe("AccessGate", () => {
  it("shows sign-in with a fixed error message when signed out", async () => {
    const { startSignIn } = await gate([{ kind: "signed_out" }], undefined, { signInError: "AccessDenied" });
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/cancelled or not allowed/);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(startSignIn).toHaveBeenCalledOnce();
  });

  it("lets a pending user send one request and shows no chat or scope", async () => {
    let resolve!: (value: RequestResult) => void;
    const request = vi.fn(() => new Promise<RequestResult>((done) => { resolve = done; }));
    await gate([{ kind: "access", access: { access_status: "pending", role: null, capabilities: [], scope_choices: [] } }], request);
    expect(screen.getByRole("heading", { name: "Waiting for approval" })).toBeTruthy();
    expect(screen.queryByLabelText("Your question")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Request access" }));
    expect((screen.getByRole("button", { name: "Sending request" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Sending request" }));
    expect(request).toHaveBeenCalledOnce();
    await act(async () => resolve({ kind: "existing" }));
    expect(screen.getByRole("status").textContent).toMatch(/already waiting for review/);
    expect(screen.queryByRole("button", { name: "Request access" })).toBeNull();
  });

  it("shows a rate limit and keeps the request button", async () => {
    await gate([{ kind: "access", access: { access_status: "pending", role: null, capabilities: [], scope_choices: [] } }], async () => ({ kind: "rate_limited", retryAfterSeconds: 30 }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Request access" })); });
    expect(screen.getByRole("alert").textContent).toBe("Too many attempts. Wait 30 seconds, then try again.");
    expect(screen.getByRole("button", { name: "Request access" })).toBeTruthy();
  });

  it("reloads the real status when the request is denied", async () => {
    const { load } = await gate([
      { kind: "access", access: { access_status: "pending", role: null, capabilities: [], scope_choices: [] } },
      { kind: "access", access: { access_status: "rejected", role: null, capabilities: [], scope_choices: [] } },
    ], async () => ({ kind: "error", error: { code: "access_denied", message: "You do not have access to this information.", retryable: false, commit_state: null } }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Request access" })); });
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: "Access request not approved" })).toBeTruthy();
  });

  it.each([["rejected", "Access request not approved"], ["revoked", "Access removed"]] as const)("shows %s status without a request button", async (status, title) => {
    await gate([{ kind: "access", access: { access_status: status, role: null, capabilities: [], scope_choices: [] } }]);
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request access" })).toBeNull();
    expect(screen.getByText(/Contact your Good Showroom administrator/)).toBeTruthy();
  });

  it("opens the chat for an approved user with scope and a usable composer", async () => {
    await gate([{ kind: "access", access: approved }]);
    expect(screen.getByTestId("scope-label").textContent).toBe("Scope: site-north");
    expect(screen.getByText("Ask a question about your permitted data to start a saved chat.")).toBeTruthy();
    expect((screen.getByLabelText("Your question") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("states when an approved role has no chat", async () => {
    await gate([{ kind: "access", access: { ...approved, capabilities: ["manage_access"] } }]);
    expect(screen.getByText("Your role does not include chat.")).toBeTruthy();
  });

  it("clears protected state on session loss and on sign out", async () => {
    const { endSession } = await gate([{ kind: "access", access: approved }, { kind: "signed_out" }]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Account menu/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" })); });
    expect(endSession).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByTestId("scope-label")).toBeNull();
  });

  it("returns to sign-in when the session is lost while checking status", async () => {
    await gate([{ kind: "access", access: { access_status: "pending", role: null, capabilities: [], scope_choices: [] } }, { kind: "signed_out" }]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check status again" })); });
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("shows a safe problem screen with retry", async () => {
    await gate([{ kind: "error", error: { code: "source_unavailable", message: "The data source is unavailable.", retryable: false, commit_state: null } }, { kind: "access", access: approved }]);
    expect(screen.getByRole("alert").textContent).toBe("The data source is unavailable.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(screen.getByTestId("scope-label")).toBeTruthy();
  });

  it("shows a link to the configured site origin when opened on another host", () => {
    render(<WrongSiteScreen siteOrigin="http://localhost:3000" path="/admin/access" />);
    const link = screen.getByRole("link", { name: "Open http://localhost:3000" });
    expect(link.getAttribute("href")).toBe("http://localhost:3000/admin/access");
  });
});
