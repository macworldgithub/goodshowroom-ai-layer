import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Home from "./page";

vi.mock("../components/access/access-gate", () => ({
  AccessGate: ({ signInError }: { signInError: string | null }) => <p data-testid="gate">{String(signInError)}</p>,
}));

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
});
