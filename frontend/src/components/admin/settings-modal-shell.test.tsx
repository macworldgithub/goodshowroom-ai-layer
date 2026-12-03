import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminClient } from "../../lib/admin-client";
import type { AccessResult } from "../../lib/access-client";
import { SettingsModalShell } from "./settings-modal-shell";

const back = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back, replace }),
}));

const approvedAdmin: AccessResult = {
  kind: "access",
  access: { access_status: "approved", role: "local_admin", capabilities: ["manage_access", "manage_settings"], scope_choices: [] },
};

function fakeClient(): AdminClient {
  return {
    options: vi.fn(async () => ({ kind: "ok", data: { scopes: [], staff: [] } })),
    roles: vi.fn(async () => ({ kind: "ok", data: { items: [], next_cursor: null, policy_version: 1 } })),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    users: vi.fn(async () => ({ kind: "ok", data: { items: [], next_cursor: null, policy_version: 1 } })),
    updateUserAccess: vi.fn(),
    mapStaff: vi.fn(),
    settings: vi.fn(async () => ({ kind: "ok", data: { policy_version: 1, settings: [] } })),
    saveSettings: vi.fn(),
    requests: vi.fn(async () => ({ kind: "ok", data: { items: [], next_cursor: null, policy_version: 1 } })),
    decideRequest: vi.fn(),
    preapprove: vi.fn(),
    revokePreapproval: vi.fn(),
  } as unknown as AdminClient;
}

describe("SettingsModalShell", () => {
  beforeEach(() => {
    back.mockReset();
    replace.mockReset();
  });

  it("closes via router.back() on close button, backdrop click, and Escape, and filters tabs by search", async () => {
    await act(async () => {
      render(<SettingsModalShell initialSection="roles" isModal dependencies={{ load: async () => approvedAdmin, client: fakeClient() }} />);
    });

    const dialog = screen.getByRole("dialog", { name: "Settings" });
    const backdrop = screen.getByTestId("settings-modal-backdrop");
    expect(backdrop.className).toContain("bg-black/60");
    expect(backdrop.className).toContain("backdrop-blur-sm");

    // Clicking inside the dialog does not close it.
    fireEvent.click(dialog);
    expect(back).not.toHaveBeenCalled();

    // Search filters sidebar items.
    fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "App" } });
    expect(screen.queryByRole("tab", { name: "Roles" })).toBeNull();
    expect(screen.getByRole("tab", { name: "App settings" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    fireEvent.click(backdrop);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(back).toHaveBeenCalledTimes(3);
  });

  it("switches tabs without rebuilding the modal or reloading lists", async () => {
    const client = fakeClient();
    await act(async () => {
      render(<SettingsModalShell initialSection="roles" isModal dependencies={{ load: async () => approvedAdmin, client }} />);
    });
    for (const name of ["People", "Requests", "App settings", "Roles"]) {
      await act(async () => { fireEvent.click(screen.getByRole("tab", { name })); });
    }
    expect(replace).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/settings/roles");
    expect(client.roles).toHaveBeenCalledTimes(1);
    expect(client.users).toHaveBeenCalledTimes(1);
    expect(client.options).toHaveBeenCalledTimes(1);
  });

  it("renders standalone fallback with a home link when isModal is false", async () => {
    await act(async () => {
      render(<SettingsModalShell initialSection="app" isModal={false} dependencies={{ load: async () => approvedAdmin, client: fakeClient() }} />);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "Close settings" }).getAttribute("href")).toBe("/");
  });
});
