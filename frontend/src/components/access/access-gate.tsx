"use client";

import Link from "next/link";

import { useCallback, useEffect, useState } from "react";
import { cachedAccess, clearAccessCache, loadOwnAccess, requestAccess, type OwnAccess, type RequestResult } from "../../lib/access-client";
import { renewLogin, useLoginRenewal } from "../../lib/login-renewal";
import { ChatWorkspace } from "../chat/chat-workspace";
import type { ChatClient } from "../../lib/chat-client";
import { AccessProblemScreen, AccessStatusScreen, LoadingScreen, SignInScreen } from "./access-screens";

type View =
  | { kind: "loading" }
  | { kind: "signed_out" }
  | { kind: "problem"; message: string }
  | { kind: "access"; access: OwnAccess };

export type AccessGateProps = {
  signInError?: string | null;
  /** Test seams. The page uses the real NextAuth and fetch. */
  dependencies?: {
    load?: typeof loadOwnAccess;
    request?: typeof requestAccess;
    startSignIn?: () => void;
    endSession?: () => Promise<unknown>;
    renew?: () => Promise<boolean>;
    chatClient?: ChatClient;
  };
};

function scopeLabel(access: OwnAccess): string | null {
  const sites = [...new Set(access.scope_choices.flatMap((choice) => choice.sites))];
  return sites.length ? sites.join(", ") : null;
}

/**
 * Decides what the signed-in person may see. The backend `/me` answer is the only
 * source. Losing the session clears all working state and shows sign-in.
 */
const ADMIN_LINK = "flex min-h-[44px] w-full items-center rounded-lg px-3 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]";

export function AccessGate({ signInError = null, dependencies = {} }: AccessGateProps) {
  const baseLoad = dependencies.load ?? loadOwnAccess;
  const renew = dependencies.renew ?? renewLogin;
  // The backend login lease is short. When it has lapsed, renew once and check again.
  const load = useCallback(async () => {
    const result = await baseLoad();
    if (result.kind === "error" && result.error.code === "authorization_unavailable" && await renew()) return baseLoad();
    return result;
  }, [baseLoad, renew]);
  const request = dependencies.request ?? requestAccess;
  // NextAuth's browser helpers load on click only. At import time they parse NEXTAUTH_URL, which the server render must not need.
  const startSignIn = dependencies.startSignIn ?? (() => { void import("next-auth/react").then(({ signIn }) => signIn("google", { callbackUrl: "/" })); });
  const endSession = dependencies.endSession ?? (() => import("next-auth/react").then(({ signOut }) => signOut({ callbackUrl: "/" })));

  const [view, setView] = useState<View>({ kind: "loading" });
  const [requestResult, setRequestResult] = useState<RequestResult | null>(null);
  const [requesting, setRequesting] = useState(false);

  useLoginRenewal(view.kind === "access", renew);

  const clearWorkingState = useCallback(() => {
    setRequestResult(null);
    setRequesting(false);
  }, []);

  const refresh = useCallback(async () => {
    const result = await load();
    if (result.kind === "access") {
      setView({ kind: "access", access: result.access });
      if (result.access.access_status !== "pending") setRequestResult(null);
    } else {
      clearWorkingState();
      setView(result.kind === "signed_out" ? { kind: "signed_out" } : { kind: "problem", message: result.error.message });
    }
  }, [load, clearWorkingState]);

  useEffect(() => {
    let active = true;
    // Show the last known access at once, then confirm it quietly in the background.
    const cached = dependencies.load ? null : cachedAccess();
    void Promise.resolve(cached).then((known) => {
      if (active && known) setView({ kind: "access", access: known });
      return load();
    }).then((result) => {
      if (!active) return;
      if (result.kind === "access") setView({ kind: "access", access: result.access });
      else setView(result.kind === "signed_out" ? { kind: "signed_out" } : { kind: "problem", message: result.error.message });
    });
    return () => { active = false; };
  }, [load, dependencies.load]);

  async function submitRequest() {
    if (requesting) return;
    setRequesting(true);
    const result = await request();
    setRequesting(false);
    if (result.kind === "signed_out") {
      clearWorkingState();
      setView({ kind: "signed_out" });
      return;
    }
    setRequestResult(result);
    // A denied or conflicting request means the account changed. Reload the real status.
    if (result.kind === "error" && (result.error.code === "access_denied" || result.error.code === "version_conflict")) await refresh();
  }

  async function doSignOut() {
    clearAccessCache();
    clearWorkingState();
    setView({ kind: "signed_out" });
    try { await endSession(); } catch { /* The sign-in screen already shows. */ }
  }

  if (view.kind === "loading") return <LoadingScreen />;
  if (view.kind === "signed_out") return <SignInScreen errorCode={signInError} onContinue={startSignIn} />;
  if (view.kind === "problem") return <AccessProblemScreen message={view.message} onRetry={() => void refresh()} onSignOut={() => void doSignOut()} />;

  const { access } = view;
  if (access.access_status !== "approved") {
    return (
      <AccessStatusScreen
        status={access.access_status}
        requestResult={requestResult}
        requesting={requesting}
        onRequest={() => void submitRequest()}
        onRefresh={() => void refresh()}
        onSignOut={() => void doSignOut()}
      />
    );
  }

  return (
    <ChatWorkspace
      scopeLabel={scopeLabel(access)}
      accountLabel={access.role ?? undefined}
      canChat={access.capabilities.includes("chat")}
      onSignOut={() => void doSignOut()}
      onSignedOut={() => { clearWorkingState(); setView({ kind: "signed_out" }); }}
      onAccessChanged={() => void refresh()}
      client={dependencies.chatClient}
      headerActions={<>
        {access.capabilities.includes("manage_access") ? <Link href="/settings/roles" className={ADMIN_LINK}>Access settings</Link> : null}
        {access.capabilities.includes("manage_settings") ? <Link href="/settings/app" className={ADMIN_LINK}>App settings</Link> : null}
        <Link href="/settings/appearance" className={ADMIN_LINK}>Appearance</Link>
      </>}
    />
  );
}
