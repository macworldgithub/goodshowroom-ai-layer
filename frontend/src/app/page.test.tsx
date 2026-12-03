import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let requestHeaders = new Headers({ host: "localhost:3000" });
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
}));
vi.mock("../components/access/access-gate", () => ({
  AccessGate: ({ signInError }: { signInError: string | null }) => <p data-testid="gate">{String(signInError)}</p>,
}));
import Home from "./page";

afterEach(() => {
  requestHeaders = new Headers({ host: "localhost:3000" });
  vi.unstubAllEnvs();
});

const page = async (search: Record<string, string | string[] | undefined>) => render(await Home({ searchParams: Promise.resolve(search) }));

describe("home page", () => {
  it("passes a short NextAuth error code to the access gate", async () => {
    await page({ error: "AccessDenied" });
    expect(screen.getByTestId("gate").textContent).toBe("AccessDenied");
  });

  it("drops a missing, repeated or unsafe error value", async () => {
    for (const error of [undefined, ["AccessDenied", "x"], "<script>", "A".repeat(41)]) {
      const { unmount } = await page({ error });
      expect(screen.getByTestId("gate").textContent).toBe("null");
      unmount();
    }
  });

  it("shows the configured site link when opened on another host", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    requestHeaders = new Headers({ host: "127.0.0.1:3000" });
    await page({});
    expect(screen.queryByTestId("gate")).toBeNull();
    expect(screen.getByRole("link", { name: "Open http://localhost:3000" }).getAttribute("href")).toBe("http://localhost:3000/");
  });
});
