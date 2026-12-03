"use client";

import type { ReactNode } from "react";
import type { RequestResult } from "../../lib/access-client";
import { Alert, AlertTitle } from "../ui/alert";

/** NextAuth error codes that reach `/?error=`. Any other value shows the default text. The raw value is never shown. */
const SIGN_IN_ERRORS: Record<string, string> = {
  AccessDenied: "Sign-in was cancelled or not allowed. Try again with your work Google account.",
  Configuration: "Sign-in is not available right now. Try again later.",
  SessionRequired: "Please sign in to continue.",
};
const DEFAULT_SIGN_IN_ERROR = "Sign-in did not finish. Try again.";

export function signInErrorText(code: string | null | undefined): string | null {
  if (!code) return null;
  return Object.hasOwn(SIGN_IN_ERRORS, code) ? SIGN_IN_ERRORS[code] : DEFAULT_SIGN_IN_ERROR;
}

const button = "min-h-[44px] rounded-lg px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed";
const primary = `${button} bg-[var(--gsr-accent)] text-white hover:bg-[var(--gsr-accent-hover)] disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]`;
const secondary = `${button} border border-[var(--gsr-border)] text-[var(--gsr-text)] bg-[var(--gsr-card)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)]`;

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl items-center px-4 py-12">
      <section className="flex w-full flex-col gap-4 rounded-xl border border-[var(--gsr-border)] bg-white p-6 sm:p-8" aria-labelledby="access-title">
        <p className="text-sm font-semibold text-[var(--gsr-selected-text)]">Good Showroom AI</p>
        <h1 id="access-title" className="text-2xl font-semibold tracking-tight text-[var(--gsr-text)]">{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function SignInScreen({ errorCode, onContinue, busy = false }: { errorCode?: string | null; onContinue: () => void; busy?: boolean }) {
  const error = signInErrorText(errorCode);
  return (
    <Frame title="Sign in">
      <p className="leading-7 text-slate-700">Use your work Google account. An administrator must approve your account before you can use chat.</p>
      {error ? <Alert tone="danger" role="alert"><AlertTitle>Sign-in problem</AlertTitle><p>{error}</p></Alert> : null}
      <button type="button" className={primary} onClick={onContinue} disabled={busy}>Continue with Google</button>
    </Frame>
  );
}

export function WrongSiteScreen({ siteOrigin, path = "/" }: { siteOrigin: string; path?: string }) {
  return (
    <Frame title="Open the configured site address">
      <p className="leading-7 text-slate-700">
        This app only accepts sign-in, sign-out, and API calls at <strong>{siteOrigin}</strong>. Open that address to continue.
      </p>
      <a href={`${siteOrigin}${path}`} className={`${primary} inline-flex items-center justify-center`}>
        Open {siteOrigin}
      </a>
    </Frame>
  );
}

export function LoadingScreen() {
  return <Frame title="Checking your access"><p role="status" className="text-slate-700">Checking your access.</p></Frame>;
}

export function AccessProblemScreen({ message, onRetry, onSignOut }: { message: string; onRetry: () => void; onSignOut: () => void }) {
  return (
    <Frame title="Access could not be checked">
      <Alert tone="danger" role="alert"><p>{message}</p></Alert>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primary} onClick={onRetry}>Try again</button>
        <button type="button" className={secondary} onClick={onSignOut}>Sign out</button>
      </div>
    </Frame>
  );
}

const CONTACT = "Contact your Good Showroom administrator if you think this is wrong.";

function requestNotice(result: RequestResult | null): { tone: "info" | "warning" | "danger"; role: "status" | "alert"; text: string } | null {
  if (!result) return null;
  switch (result.kind) {
    case "created": return { tone: "info", role: "status", text: "Request sent. An administrator will review it." };
    case "existing": return { tone: "info", role: "status", text: "Your request is already waiting for review. No new request was made." };
    case "rate_limited": return { tone: "warning", role: "alert", text: result.retryAfterSeconds === null ? "Too many attempts. Wait a few minutes, then try again." : `Too many attempts. Wait ${result.retryAfterSeconds} seconds, then try again.` };
    case "error": return { tone: "danger", role: "alert", text: result.error.message };
    default: return null;
  }
}

export type StatusScreenProps = {
  status: "pending" | "rejected" | "revoked";
  requestResult: RequestResult | null;
  requesting: boolean;
  onRequest: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
};

/** Own status only. It shows no role, scope, data or chat before approval. */
export function AccessStatusScreen({ status, requestResult, requesting, onRequest, onRefresh, onSignOut }: StatusScreenProps) {
  const notice = requestNotice(requestResult);
  const sent = requestResult?.kind === "created" || requestResult?.kind === "existing";
  const title = status === "pending" ? "Waiting for approval" : status === "rejected" ? "Access request not approved" : "Access removed";
  return (
    <Frame title={title}>
      {status === "pending" ? (
        <>
          <p className="leading-7 text-slate-700">Your account does not have access yet. Send a request if you have not sent one. Sending again does not make a second request.</p>
          {notice ? <Alert tone={notice.tone} role={notice.role}><p>{notice.text}</p></Alert> : null}
          <div className="flex flex-wrap gap-3">
            {!sent ? <button type="button" className={primary} onClick={onRequest} disabled={requesting}>{requesting ? "Sending request" : "Request access"}</button> : null}
            <button type="button" className={secondary} onClick={onRefresh}>Check status again</button>
            <button type="button" className={secondary} onClick={onSignOut}>Sign out</button>
          </div>
        </>
      ) : (
        <>
          <p className="leading-7 text-slate-700">
            {status === "rejected" ? "An administrator did not approve your access request." : "An administrator removed your access."} {CONTACT}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={secondary} onClick={onRefresh}>Check status again</button>
            <button type="button" className={secondary} onClick={onSignOut}>Sign out</button>
          </div>
        </>
      )}
    </Frame>
  );
}
