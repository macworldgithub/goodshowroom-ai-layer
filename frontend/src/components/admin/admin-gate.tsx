"use client";

import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import { cachedAccess, loadOwnAccess } from "../../lib/access-client";
import { createAdminClient, type AdminClient } from "../../lib/admin-client";
import { renewLogin, useLoginRenewal } from "../../lib/login-renewal";
import { AccessAdmin } from "./access-admin";
import { SettingsAdmin } from "./settings-admin";

type View = "loading" | "signed_out" | "denied" | "problem" | "allowed";

/** Shows access settings only when `/me` reports `manage_access`. The server still checks every call. */
export function AdminGate({ capability = "manage_access", dependencies = {} }: { capability?: "manage_access" | "manage_settings"; dependencies?: { load?: typeof loadOwnAccess; client?: AdminClient; renew?: () => Promise<boolean> } }) {
  const load = dependencies.load ?? loadOwnAccess;
  const client = useMemo(() => dependencies.client ?? createAdminClient(), [dependencies.client]);
  const renew = dependencies.renew ?? renewLogin;
  const [view, setView] = useState<View>("loading");
  useLoginRenewal(view === "allowed", renew);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const result = await load();
      if (result.kind === "error" && result.error.code === "authorization_unavailable" && await renew()) return load();
      return result;
    };
    const known = dependencies.load ? null : cachedAccess();
    void Promise.resolve(known).then((access) => {
      if (active && access) setView(access.access_status === "approved" && access.capabilities.includes(capability) ? "allowed" : "denied");
      return check();
    }).then((result) => {
      if (!active) return;
      if (result.kind === "signed_out") setView("signed_out");
      else if (result.kind === "error") setView("problem");
      else setView(result.access.access_status === "approved" && result.access.capabilities.includes(capability) ? "allowed" : "denied");
    });
    return () => { active = false; };
  }, [load, renew, capability, dependencies.load]);

  const settings = capability === "manage_settings";
  if (view === "allowed") return settings ? <SettingsAdmin client={client} onSignedOut={() => setView("signed_out")} /> : <AccessAdmin client={client} onSignedOut={() => setView("signed_out")} />;
  const text = view === "loading" ? "Checking your access." : view === "signed_out" ? "Please sign in first." : view === "denied" ? settings ? "You do not have permission to manage settings." : "You do not have permission to manage access." : "Access could not be checked. Try again later.";
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold">{settings ? "App settings" : "Access settings"}</h1>
      <p role={view === "loading" ? "status" : "alert"} className="text-slate-700">{text}</p>
      {view !== "loading" ? <Link href="/" className="min-h-[44px] self-start rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium">Go to the home page</Link> : null}
    </main>
  );
}
