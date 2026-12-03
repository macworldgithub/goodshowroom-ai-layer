import "server-only";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Return the configured site origin when a page request arrives on another
 * host (such as `127.0.0.1:3000` when `NEXTAUTH_URL` is `http://localhost:3000`).
 * Never uses request headers to build the returned origin.
 */
export function wrongSiteOrigin(requestHeaders: Pick<Headers, "get">, configuredUrl = process.env.NEXTAUTH_URL): string | null {
  if (!configuredUrl) return null;
  let expected: URL;
  try { expected = new URL(configuredUrl); } catch { return null; }
  const allowedHttp = expected.protocol === "http:" && LOOPBACK.has(expected.hostname);
  if (expected.username || expected.password || expected.search || expected.hash || (expected.pathname !== "/" && expected.pathname !== "/api/auth") || (expected.protocol !== "https:" && !allowedHttp)) {
    return null;
  }
  const host = requestHeaders.get("host");
  const forwardedHost = requestHeaders.get("x-forwarded-host");
  const matchesHost = host?.toLowerCase() === expected.host.toLowerCase();
  const matchesForwarded = !forwardedHost || forwardedHost.toLowerCase() === expected.host.toLowerCase();
  return matchesHost && matchesForwarded ? null : expected.origin;
}
