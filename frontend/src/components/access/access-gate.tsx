"use client";

import Link from "next/link";

import { useCallback, useEffect, useState } from "react";
import { loadOwnAccess, requestAccess, type OwnAccess, type RequestResult } from "../../lib/access-client";
import { renewLogin, useLoginRenewal } from "../../lib/login-renewal";
import { WorkspaceShell } from "../chat/workspace-shell";
import { Composer } from "../chat/composer";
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
  const [draft, setDraft] = useState("");

  useLoginRenewal(view.kind === "access", renew);

  const clearWorkingState = useCallback(() => {
    setRequestResult(null);
    setRequesting(false);
    setDraft("");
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
    void load().then((result) => {
      if (!active) return;
      if (result.kind === "access") setView({ kind: "access", access: result.access });
      else setView(result.kind === "signed_out" ? { kind: "signed_out" } : { kind: "problem", message: result.error.message });
    });
    return () => { active = false; };
  }, [load]);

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

  const canChat = access.capabilities.includes("chat");
  return (
    <WorkspaceShell
      mode="saved"
      scopeLabel={scopeLabel(access)}
      accountLabel={access.role ?? undefined}
      chats={[]}
      onSelectChat={() => {}}
      onNewChat={() => {}}
      onSignOut={() => void doSignOut()}
      headerActions={access.capabilities.includes("manage_access")
        ? <Link href="/admin/access" className="min-h-[44px] content-center rounded-lg px-3 text-sm font-medium text-blue-800 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">Access settings</Link>
        : null}
      composer={<Composer value={draft} onValueChange={setDraft} onSubmit={() => {}} unavailableReason={canChat ? "Chat is not connected yet. It arrives in a later update." : "Your role does not include chat."} />}
    >
      <p className="text-slate-700">Your access is approved. Chat history and answers arrive in a later update.</p>
    </WorkspaceShell>
  );
}
