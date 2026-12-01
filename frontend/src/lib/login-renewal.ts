"use client";

import { useEffect } from "react";

type Fetch = typeof fetch;

/** Renew the short backend login lease through NextAuth's session update (POST with its CSRF token). */
export async function renewLogin(fetchImpl: Fetch = fetch): Promise<boolean> {
  try {
    const csrf = await fetchImpl("/api/auth/csrf", { credentials: "same-origin", cache: "no-store" });
    if (!csrf.ok) return false;
    const token = ((await csrf.json()) as { csrfToken?: unknown }).csrfToken;
    if (typeof token !== "string" || !token) return false;
    const response = await fetchImpl("/api/auth/session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ csrfToken: token, data: {} }),
    });
    if (!response.ok) return false;
    const session = (await response.json()) as { expires?: unknown } | null;
    return Boolean(session && typeof session.expires === "string");
  } catch {
    return false;
  }
}

export const RENEW_EVERY_MS = 2 * 60 * 1000;

/** While `active`, renew the lease every two minutes (the lease lasts five). Stores nothing. */
export function useLoginRenewal(active: boolean, renew: () => Promise<boolean> = renewLogin) {
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => { void renew(); }, RENEW_EVERY_MS);
    return () => clearInterval(timer);
  }, [active, renew]);
}
