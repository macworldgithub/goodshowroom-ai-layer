// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { wrongSiteOrigin } from "./site-origin";

describe("wrongSiteOrigin", () => {
  it("returns null when Host matches NEXTAUTH_URL", () => {
    const headers = new Headers({ host: "localhost:3000" });
    expect(wrongSiteOrigin(headers, "http://localhost:3000")).toBeNull();
  });

  it("returns the configured origin when Host is a different loopback host", () => {
    const headers = new Headers({ host: "127.0.0.1:3000" });
    expect(wrongSiteOrigin(headers, "http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("returns the configured origin when X-Forwarded-Host differs", () => {
    const headers = new Headers({ host: "localhost:3000", "x-forwarded-host": "127.0.0.1:3000" });
    expect(wrongSiteOrigin(headers, "http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("returns null when NEXTAUTH_URL is missing or invalid", () => {
    const headers = new Headers({ host: "127.0.0.1:3000" });
    expect(wrongSiteOrigin(headers, "")).toBeNull();
    expect(wrongSiteOrigin(headers, "not-a-url")).toBeNull();
    expect(wrongSiteOrigin(headers, "http://evil.example:3000")).toBeNull();
  });
});
