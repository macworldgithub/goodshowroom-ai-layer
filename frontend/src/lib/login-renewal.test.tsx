import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccessGate } from "../components/access/access-gate";
import type { AccessResult } from "./access-client";
import { renewLogin, RENEW_EVERY_MS, useLoginRenewal } from "./login-renewal";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("renewLogin", () => {
  it("posts the NextAuth CSRF token to the session update route", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = (async (path: string, init?: RequestInit) => {
      calls.push([path, init]);
      return path === "/api/auth/csrf" ? json({ csrfToken: "token-1" }) : json({ user: {}, expires: "2026-11-30T19:00:00.000Z" });
    }) as typeof fetch;
    expect(await renewLogin(fetchImpl)).toBe(true);
    expect(calls[1][0]).toBe("/api/auth/session");
    expect(calls[1][1]?.method).toBe("POST");
    expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ csrfToken: "token-1", data: {} });
  });

  it("reports failure for an empty session, a bad token or a network error", async () => {
    const emptySession = (async (path: string) => (path === "/api/auth/csrf" ? json({ csrfToken: "t" }) : json({}))) as typeof fetch;
    expect(await renewLogin(emptySession)).toBe(false);
    expect(await renewLogin((async () => json({ csrfToken: 5 })) as typeof fetch)).toBe(false);
    expect(await renewLogin((async () => { throw new Error("offline"); }) as typeof fetch)).toBe(false);
  });
});

describe("useLoginRenewal", () => {
  function Probe({ active, renew }: { active: boolean; renew: () => Promise<boolean> }) {
    useLoginRenewal(active, renew);
    return null;
  }
  it("renews every two minutes only while active", () => {
    vi.useFakeTimers();
    try {
      const renew = vi.fn(async () => true);
      const { rerender, unmount } = render(<Probe active={false} renew={renew} />);
      vi.advanceTimersByTime(RENEW_EVERY_MS * 2);
      expect(renew).not.toHaveBeenCalled();
      rerender(<Probe active renew={renew} />);
      vi.advanceTimersByTime(RENEW_EVERY_MS * 2);
      expect(renew).toHaveBeenCalledTimes(2);
      unmount();
      vi.advanceTimersByTime(RENEW_EVERY_MS);
      expect(renew).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
});

describe("AccessGate lease recovery", () => {
  const lapsed: AccessResult = { kind: "error", error: { code: "authorization_unavailable", message: "Access could not be verified.", retryable: false, commit_state: null } };
  const approved: AccessResult = { kind: "access", access: { access_status: "approved", role: "admin", capabilities: ["manage_access"], scope_choices: [] } };

  it("renews once and checks again when the lease has lapsed", async () => {
    const load = vi.fn().mockResolvedValueOnce(lapsed).mockResolvedValueOnce(approved);
    const renew = vi.fn(async () => true);
    await act(async () => { render(<AccessGate dependencies={{ load, renew }} />); });
    expect(renew).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    expect(screen.getByRole("link", { name: "Access settings" }).getAttribute("href")).toBe("/settings/roles");
  });

  it("shows the problem when renewal fails", async () => {
    const load = vi.fn(async () => lapsed);
    await act(async () => { render(<AccessGate dependencies={{ load, renew: async () => false }} />); });
    expect(load).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Access could not be checked" })).toBeTruthy();
  });
});
