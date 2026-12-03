"use client";

import { useEffect, useState } from "react";
import type { AdminClient, AdminOptions, CallResult, MutationResult, RequestItem, RequestPage, RoleItem, ScopeGrant } from "../../lib/admin-client";
import { Alert, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { explainError, GrantList, Problems } from "./access-admin";
import { GrantEditor } from "./grant-editor";
import { grantProblems, narrowToRole } from "./grant-rules";

const primary = "min-h-[44px] rounded-lg bg-[var(--gsr-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--gsr-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]";
const secondary = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] px-4 text-sm font-medium text-[var(--gsr-text)] bg-[var(--gsr-card)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]";
const danger = "min-h-[44px] rounded-lg border border-red-700 px-4 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]";
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,189}\.[^\s@]{2,63}$/;

type Notice = { tone: "info" | "danger"; title: string; text: string } | null;

type Shared = {
  client: AdminClient;
  options: AdminOptions;
  roles: RoleItem[];
  /** Newest policy version the page has seen. */
  policyVersion: number;
  onSignedOut: () => void;
  /** Called after a confirmed save, so the parent can reload its lists. */
  onSaved: (policyVersion: number) => void;
};

/** Role choice plus a narrowing grant editor. Shared by request approval and preapproval. */
function RoleAndScope({ roles, options, roleId, scope, onRole, onScope }: {
  roles: RoleItem[]; options: AdminOptions; roleId: string | null; scope: ScopeGrant[];
  onRole: (id: string | null) => void; onScope: (scope: ScopeGrant[]) => void;
}) {
  const role = roles.find((item) => item.id === roleId) ?? null;
  return (
    <>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Role
        <select className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={roleId ?? ""} onChange={(event) => onRole(event.target.value || null)}>
          <option value="">Choose a role</option>
          {roles.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name_key}</option>)}
        </select>
      </label>
      {role ? (
        <>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-sm font-semibold">Role maximum</p>
            <GrantList grants={role.grants} empty="This role has no data access." />
          </div>
          <GrantEditor legend="This person's data access (can only narrow the role)" options={narrowToRole(options.scopes, role.grants)} value={scope} onChange={onScope} />
        </>
      ) : null}
    </>
  );
}

function scopeProblems(roles: RoleItem[], options: AdminOptions, roleId: string | null, scope: ScopeGrant[]): string[] {
  const role = roles.find((item) => item.id === roleId) ?? null;
  if (!role) return ["Choose an active role."];
  return [
    ...(scope.length === 0 ? ["Add at least one grant. Access needs explicit data access."] : []),
    ...grantProblems(scope, narrowToRole(options.scopes, role.grants)),
  ];
}

const STATUSES: RequestItem["status"][] = ["pending", "approved", "rejected"];

/** Access requests: a bounded list by status and an approve or reject decision for a pending request. */
export function RequestsPanel({ client, options, roles, policyVersion, onSignedOut, onSaved }: Shared) {
  const [status, setStatus] = useState<RequestItem["status"]>("pending");
  const [cursor, setCursor] = useState<string | null>(null);
  const [page, setPage] = useState<RequestPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<RequestItem | null>(null);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [scope, setScope] = useState<ScopeGrant[]>([]);
  const [confirm, setConfirm] = useState<"approve" | "reject" | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    void client.requests(cursor, status).then((result) => {
      if (!active) return;
      if (result.kind === "ok") { setPage(result.data); setError(null); }
      else if (result.kind === "signed_out") onSignedOut();
      else setError(result.error.message);
    });
    return () => { active = false; };
  }, [client, cursor, status, reloadKey, onSignedOut]);

  const version = Math.max(policyVersion, page?.policy_version ?? 0);
  const problems = confirm === "reject" ? [] : scopeProblems(roles, options, roleId, scope);

  function open(item: RequestItem) {
    setNotice(null); setSelected(item); setRoleId(null); setScope([]); setConfirm(null);
  }

  async function save() {
    if (!selected || !confirm) return;
    setSaving(true); setNotice(null);
    const body = confirm === "approve"
      ? { decision: "approve" as const, role_id: roleId, scope_limit: scope, expected_policy_version: version }
      : { decision: "reject" as const, role_id: null, scope_limit: [], expected_policy_version: version };
    const result: CallResult<MutationResult> = await client.decide(selected.id, body);
    setSaving(false);
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "ok") {
      setNotice({ tone: "info", title: "Saved", text: `The server ${result.data.status === "approved" ? "approved" : "rejected"} the request from ${selected.email}.` });
      setSelected(null);
      onSaved(result.data.policy_version);
    } else {
      setNotice({ tone: "danger", title: "Not saved", text: explainError(result.error) });
      setConfirm(null);
    }
    // The list reloads after every outcome, so a stale request never stays on screen.
    setReloadKey((key) => key + 1);
  }

  return (
    <section aria-label="Access requests" className="flex flex-col gap-3">
      <label className="flex max-w-xs flex-col gap-1 text-sm font-medium">
        Request status
        <select className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={status}
          onChange={(event) => { setCursor(null); setSelected(null); setStatus(event.target.value as RequestItem["status"]); }}>
          {STATUSES.map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
        </select>
      </label>
      {notice ? <Alert tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}><AlertTitle>{notice.title}</AlertTitle><p>{notice.text}</p></Alert> : null}
      {error ? <Alert tone="danger" role="alert"><AlertTitle>Could not load requests</AlertTitle><p>{error}</p></Alert> : null}

      {selected ? (
        <section aria-label="Review request" className="flex flex-col gap-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
          <h2 className="text-lg font-semibold">Request from {selected.email}</h2>
          <RoleAndScope roles={roles} options={options} roleId={roleId} scope={scope}
            onRole={(id) => { setRoleId(id); setScope([]); setConfirm(null); }} onScope={(next) => { setScope(next); setConfirm(null); }} />
          <Problems items={confirm === "reject" ? [] : problems} />
          {confirm === "approve" && !problems.length ? (
            <Alert tone="info" role="status">
              <AlertTitle>Review before approving</AlertTitle>
              <p className="text-sm">{selected.email} gets only:</p>
              <GrantList grants={scope} empty="No data access." />
              <p className="mt-2 text-sm">Access starts only after the server confirms the approval.</p>
            </Alert>
          ) : null}
          {confirm === "reject" ? (
            <Alert tone="warning" role="alert">
              <AlertTitle>Reject this request?</AlertTitle>
              <p className="text-sm">{selected.email} will see that the request was not approved.</p>
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {confirm === "approve" && !problems.length
              ? <button type="button" className={primary} disabled={saving} onClick={() => void save()}>{saving ? "Saving" : "Confirm approval"}</button>
              : confirm !== "reject" ? <button type="button" className={primary} disabled={problems.length > 0} onClick={() => setConfirm("approve")}>Review approval</button> : null}
            {confirm === "reject"
              ? <button type="button" className={danger} disabled={saving} onClick={() => void save()}>{saving ? "Saving" : "Confirm rejection"}</button>
              : <button type="button" className={danger} onClick={() => setConfirm("reject")}>Reject request</button>}
            <button type="button" className={secondary} onClick={() => setSelected(null)}>Cancel</button>
          </div>
        </section>
      ) : null}

      {!page ? <p role="status">Loading requests.</p> : page.items.length === 0 ? <p className="text-sm text-slate-700">No {status} requests on this page.</p> : (
        <ul className="flex flex-col gap-2">
          {page.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-semibold">{item.email}</p>
              <Badge tone={item.status === "approved" ? "good" : item.status === "rejected" ? "danger" : "warning"}>{item.status}</Badge>
              <p className="text-sm text-slate-600">Sent {new Date(item.created_at).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}</p>
              {item.status === "pending" ? <button type="button" className={`${secondary} ml-auto`} onClick={() => open(item)}>Review request from {item.email}</button> : null}
            </li>
          ))}
        </ul>
      )}
      {page ? (
        <div className="flex gap-3">
          <button type="button" className={secondary} disabled={!cursor} onClick={() => setCursor(null)}>First page</button>
          <button type="button" className={secondary} disabled={!page.next_cursor} onClick={() => setCursor(page.next_cursor ?? null)}>Next page</button>
        </div>
      ) : null}
    </section>
  );
}

type Created = { id: string; email: string; status: MutationResult["status"] };

/** Convert a local date-time input to UTC ISO, or null when empty. A past time is refused. */
export function expiryToIso(local: string, now = Date.now()): string | null | "invalid" {
  if (!local) return null;
  const time = new Date(local).getTime();
  if (!Number.isFinite(time) || time <= now) return "invalid";
  return new Date(time).toISOString();
}

/**
 * Preapprove an email with a role and narrowed scope. The person gets that
 * access on first Google sign-in. The API has no preapproval list, so only
 * entries created in this browser session can be revoked here.
 */
export function PreapprovalPanel({ client, options, roles, policyVersion, onSignedOut, onSaved }: Shared) {
  const [email, setEmail] = useState("");
  const [expiry, setExpiry] = useState("");
  const [roleId, setRoleId] = useState<string | null>(null);
  const [scope, setScope] = useState<ScopeGrant[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [created, setCreated] = useState<Created[]>([]);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [latest, setLatest] = useState(policyVersion);
  const version = Math.max(policyVersion, latest);

  const expires = expiryToIso(expiry);
  const problems = [
    ...(EMAIL.test(email.trim()) ? [] : ["Enter one valid email address."]),
    ...(expires === "invalid" ? ["The expiry must be a future date and time, or empty."] : []),
    ...scopeProblems(roles, options, roleId, scope),
  ];
  const change = () => setReviewing(false);

  function outcome(result: CallResult<MutationResult>, success: string): boolean {
    if (result.kind === "signed_out") { onSignedOut(); return false; }
    if (result.kind === "ok") {
      setLatest(result.data.policy_version);
      setNotice({ tone: "info", title: "Saved", text: success });
      onSaved(result.data.policy_version);
      return true;
    }
    setNotice({ tone: "danger", title: "Not saved", text: result.error.code === "version_conflict"
      ? "A preapproval for this email already exists with different settings, or access settings changed. Nothing was overwritten. Check and try again."
      : explainError(result.error) });
    return false;
  }

  async function save() {
    if (problems.length || expires === "invalid") return;
    setSaving(true); setNotice(null);
    const address = email.trim();
    const result = await client.preapprove({ email: address, role_id: roleId as string, scope_limit: scope, expires_at: expires, expected_policy_version: version });
    setSaving(false);
    if (outcome(result, `The server saved the preapproval for ${address}. It stays pending until that person signs in with Google.`) && result.kind === "ok") {
      setCreated((list) => [{ id: result.data.id, email: address, status: result.data.status }, ...list.filter((item) => item.id !== result.data.id)]);
      setEmail(""); setExpiry(""); setRoleId(null); setScope([]); setReviewing(false);
    }
  }

  async function revoke(item: Created) {
    setSaving(true); setNotice(null);
    const result = await client.revokePreapproval(item.id, version);
    setSaving(false); setRevoking(null);
    if (outcome(result, `The server revoked the preapproval for ${item.email}.`) && result.kind === "ok") {
      setCreated((list) => list.map((entry) => (entry.id === item.id ? { ...entry, status: result.data.status } : entry)));
    }
  }

  return (
    <section aria-label="Preapprove email" className="flex flex-col gap-4">
      {notice ? <Alert tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}><AlertTitle>{notice.title}</AlertTitle><p>{notice.text}</p></Alert> : null}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
        <h2 className="text-lg font-semibold">Preapprove an email</h2>
        <p className="text-sm text-slate-700">The person gets this access the first time they sign in with this Google email. They do not need to send a request.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Email
          <input type="email" autoComplete="off" className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={email} onChange={(event) => { change(); setEmail(event.target.value); }} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expires (optional, your local time)
          <input type="datetime-local" className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={expiry} onChange={(event) => { change(); setExpiry(event.target.value); }} />
        </label>
        <RoleAndScope roles={roles} options={options} roleId={roleId} scope={scope}
          onRole={(id) => { change(); setRoleId(id); setScope([]); }} onScope={(next) => { change(); setScope(next); }} />
        <Problems items={problems} />
        {reviewing && !problems.length ? (
          <Alert tone="info" role="status">
            <AlertTitle>Review before saving</AlertTitle>
            <p className="text-sm">{email.trim()} gets role {roles.find((item) => item.id === roleId)?.name_key} with only:</p>
            <GrantList grants={scope} empty="No data access." />
            <p className="mt-2 text-sm">{expires ? `The preapproval expires ${new Date(expires).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}.` : "The preapproval has no expiry."}</p>
          </Alert>
        ) : null}
        <div className="flex flex-wrap gap-3">
          {reviewing && !problems.length
            ? <button type="button" className={primary} disabled={saving} onClick={() => void save()}>{saving ? "Saving" : "Confirm preapproval"}</button>
            : <button type="button" className={primary} disabled={problems.length > 0} onClick={() => setReviewing(true)}>Review preapproval</button>}
        </div>
      </section>

      <section aria-label="Preapprovals made in this session" className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Preapprovals made in this session</h2>
        <p className="text-sm text-slate-700">The server has no preapproval list yet, so only entries made here since this page opened can be revoked here.</p>
        {created.length === 0 ? <p className="text-sm text-slate-700">None yet.</p> : (
          <ul className="flex flex-col gap-2">
            {created.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
                <p className="font-semibold">{item.email}</p>
                <Badge tone={item.status === "revoked" ? "neutral" : "warning"}>{item.status}</Badge>
                {item.status === "pending" ? (
                  revoking === item.id ? (
                    <span className="ml-auto flex gap-2">
                      <button type="button" className={danger} disabled={saving} onClick={() => void revoke(item)}>Confirm revoke for {item.email}</button>
                      <button type="button" className={secondary} onClick={() => setRevoking(null)}>Keep</button>
                    </span>
                  ) : <button type="button" className={`${danger} ml-auto`} onClick={() => setRevoking(item.id)}>Revoke preapproval for {item.email}</button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
