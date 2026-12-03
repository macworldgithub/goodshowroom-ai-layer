"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadErrorText } from "../../lib/api-call";
import type { AdminClient, ApiError, Capability, CallResult, RoleItem, RolePage, ScopeGrant, UserItem, UserPage, AdminOptions } from "../../lib/admin-client";
import { Alert, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { PreapprovalPanel, RequestsPanel } from "./access-requests";
import { StaffMapping } from "./staff-mapping";
import { SettingsFrame } from "./settings-frame";
import { GrantEditor } from "./grant-editor";
import { describeGrant, grantProblems, narrowToRole } from "./grant-rules";

const CAPABILITIES: Array<[Capability, string]> = [
  ["chat", "Use chat"],
  ["review_saved_chats", "Review saved chats"],
  ["manage_access", "Manage access"],
  ["manage_settings", "Manage settings"],
];
const STATUSES: UserItem["approval_status"][] = ["approved", "pending", "rejected", "revoked"];
const NAME = /^[a-z0-9_-]{1,100}$/;

const primary = "min-h-[44px] rounded-lg bg-[var(--gsr-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--gsr-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]";
const secondary = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] px-4 text-sm font-medium text-[var(--gsr-text)] bg-[var(--gsr-card)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]";
const danger = "min-h-[44px] rounded-lg border border-red-700 px-4 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]";

type Notice = { tone: "info" | "danger"; title: string; text: string } | null;

/** Plain-language meaning for a refused write. The server never says which rule refused it. */
export function explainError(error: ApiError): string {
  switch (error.code) {
    case "version_conflict": return "This record or the access policy changed since you opened it. The latest values were loaded. Check them and try again.";
    case "access_denied": return "The server refused this change. Common reasons: it changes your own account or role, it would remove the last active administrator, or it gives more access than you have.";
    case "invalid_request": return "The server did not accept these values. Check the choices and try again.";
    case "rate_limited": return "Too many changes in a short time. Wait, then try again.";
    case "persistence_failed": return error.commit_state === "unknown"
      ? "Save status unknown. The server could not confirm the change and its audit record. Reload and check before you try again."
      : "Not saved. The server could not store the change and its audit record. Nothing changed.";
    default: return error.message;
  }
}

export function Problems({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <Alert tone="warning" role="alert">
      <AlertTitle>Fix these before saving</AlertTitle>
      <ul className="list-disc pl-5">{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </Alert>
  );
}

export function GrantList({ grants, empty }: { grants: readonly ScopeGrant[]; empty: string }) {
  if (!grants.length) return <p className="text-sm text-slate-700">{empty}</p>;
  return <ul className="list-disc pl-5 text-sm text-slate-800">{grants.map((grant, index) => <li key={index}>{describeGrant(grant)}</li>)}</ul>;
}

type RoleDraft = { id: string | null; version: number; name_key: string; active: boolean; wasActive: boolean; capabilities: Capability[]; grants: ScopeGrant[] };

function draftFromRole(role: RoleItem | null): RoleDraft {
  return role
    ? { id: role.id, version: role.version, name_key: role.name_key, active: role.active, wasActive: role.active, capabilities: [...role.capabilities], grants: structuredClone(role.grants) }
    : { id: null, version: 0, name_key: "", active: true, wasActive: false, capabilities: [], grants: [] };
}

function RoleForm({ draft, options, saving, onChange, onSave, onCancel }: {
  draft: RoleDraft; options: AdminOptions; saving: boolean;
  onChange: (draft: RoleDraft) => void; onSave: () => void; onCancel: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const problems = [
    ...(NAME.test(draft.name_key) ? [] : ["Name: use 1 to 100 lowercase letters, digits, - or _."]),
    ...grantProblems(draft.grants, options.scopes),
  ];
  const deactivating = draft.wasActive && !draft.active;
  return (
    <section aria-label={draft.id ? "Edit role" : "New role"} className="flex flex-col gap-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
      <h2 className="text-lg font-semibold">{draft.id ? `Edit role ${draft.name_key}` : "New role"}</h2>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Name
        <input className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={draft.name_key}
          onChange={(event) => { setReviewing(false); onChange({ ...draft, name_key: event.target.value }); }} />
      </label>
      <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="h-4 w-4" checked={draft.active} onChange={(event) => { setReviewing(false); onChange({ ...draft, active: event.target.checked }); }} />
        Active
      </label>
      <fieldset className="rounded-lg border border-slate-300 p-3">
        <legend className="px-1 text-sm font-semibold">Abilities</legend>
        {CAPABILITIES.map(([capability, label]) => (
          <label key={capability} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={draft.capabilities.includes(capability)}
              onChange={() => { setReviewing(false); onChange({ ...draft, capabilities: draft.capabilities.includes(capability) ? draft.capabilities.filter((item) => item !== capability) : [...draft.capabilities, capability] }); }} />
            {label}
          </label>
        ))}
      </fieldset>
      <GrantEditor legend="Role maximum data access" options={options.scopes} value={draft.grants} onChange={(grants) => { setReviewing(false); onChange({ ...draft, grants }); }} />
      <Problems items={problems} />
      {reviewing && !problems.length ? (
        <Alert tone={deactivating ? "warning" : "info"} role="status">
          <AlertTitle>Review before saving</AlertTitle>
          <p className="text-sm">This role is the maximum. Each person with it can be narrowed further, never widened. Access changes only after the server confirms the save.</p>
          <p className="mt-2 text-sm">Abilities: {draft.capabilities.length ? draft.capabilities.join(", ") : "none"}.</p>
          <GrantList grants={draft.grants} empty="No data access." />
          {deactivating ? <p className="mt-2 text-sm font-semibold">Deactivating this role removes its access from everyone who has it.</p> : null}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {reviewing && !problems.length
          ? <button type="button" className={primary} disabled={saving} onClick={onSave}>{saving ? "Saving" : "Confirm and save"}</button>
          : <button type="button" className={primary} disabled={problems.length > 0} onClick={() => setReviewing(true)}>Review changes</button>}
        <button type="button" className={secondary} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

type UserDraft = { user: UserItem; roleId: string | null; scope: ScopeGrant[]; confirm: "approve" | "revoke" | null };

function UserForm({ draft, roles, options, saving, onChange, onSave, onCancel }: {
  draft: UserDraft; roles: RoleItem[]; options: AdminOptions; saving: boolean;
  onChange: (draft: UserDraft) => void; onSave: (action: "approve" | "revoke") => void; onCancel: () => void;
}) {
  const role = roles.find((item) => item.id === draft.roleId) ?? null;
  const allowed = role ? narrowToRole(options.scopes, role.grants) : [];
  const problems = [
    ...(role ? [] : ["Choose an active role."]),
    ...(role && draft.scope.length === 0 ? ["Add at least one grant. An approved person needs explicit data access."] : []),
    ...grantProblems(draft.scope, allowed),
  ];
  const needsMapping = draft.scope.some((grant) => grant.record_mode === "assigned");
  return (
    <section aria-label="Edit person access" className="flex flex-col gap-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
      <h2 className="text-lg font-semibold">Access for {draft.user.email}</h2>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Role
        <select className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3" value={draft.roleId ?? ""}
          onChange={(event) => onChange({ ...draft, roleId: event.target.value || null, scope: [], confirm: null })}>
          <option value="">Choose a role</option>
          {roles.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name_key}</option>)}
        </select>
      </label>
      {role ? (
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-sm font-semibold">Role maximum</p>
          <GrantList grants={role.grants} empty="This role has no data access." />
        </div>
      ) : null}
      {role ? <GrantEditor legend="This person's data access (can only narrow the role)" options={allowed} value={draft.scope} onChange={(scope) => onChange({ ...draft, scope, confirm: null })} /> : null}
      {needsMapping ? <p className="text-sm text-slate-700">Assigned records need a staff mapping for this person. Without one, the person sees no assigned records.</p> : null}
      <Problems items={draft.confirm === "approve" || draft.confirm === null ? problems : []} />
      {draft.confirm === "approve" && !problems.length ? (
        <Alert tone="info" role="status">
          <AlertTitle>Review before saving</AlertTitle>
          <p className="text-sm">Role {role?.name_key}. This person gets only:</p>
          <GrantList grants={draft.scope} empty="No data access." />
          <p className="mt-2 text-sm">Effective access changes only after the server confirms the save.</p>
        </Alert>
      ) : null}
      {draft.confirm === "revoke" ? (
        <Alert tone="warning" role="alert">
          <AlertTitle>Revoke all access?</AlertTitle>
          <p className="text-sm">{draft.user.email} loses chat and data access. Saved chats stay. You can approve the person again later.</p>
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {draft.confirm === "approve" && !problems.length
          ? <button type="button" className={primary} disabled={saving} onClick={() => onSave("approve")}>{saving ? "Saving" : "Confirm and save"}</button>
          : draft.confirm !== "revoke" ? <button type="button" className={primary} disabled={problems.length > 0} onClick={() => onChange({ ...draft, confirm: "approve" })}>Review changes</button> : null}
        {draft.user.approval_status === "approved" ? (
          draft.confirm === "revoke"
            ? <button type="button" className={danger} disabled={saving} onClick={() => onSave("revoke")}>{saving ? "Revoking" : "Confirm revoke"}</button>
            : <button type="button" className={danger} onClick={() => onChange({ ...draft, confirm: "revoke" })}>Revoke access</button>
        ) : null}
        <button type="button" className={secondary} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

export type AccessTab = "requests" | "preapprovals" | "roles" | "people" | "staff";
const TABS: Array<[AccessTab, string]> = [["requests", "Requests"], ["preapprovals", "Preapprovals"], ["roles", "Roles"], ["people", "People"], ["staff", "Staff mapping"]];

export type AccessAdminProps = { client: AdminClient; onSignedOut: () => void; embedded?: boolean; controlledTab?: AccessTab };

/**
 * Role and employee-access management. Lists, choices and versions all come
 * from the server. A save shows success only after the server confirms it.
 */
export function AccessAdmin({ client, onSignedOut, embedded = false, controlledTab }: AccessAdminProps) {
  const [internalTab, setInternalTab] = useState<AccessTab>("requests");
  const tab = controlledTab ?? internalTab;
  const setTab = setInternalTab;
  const [options, setOptions] = useState<AdminOptions | null>(null);
  const [roles, setRoles] = useState<RolePage | null>(null);
  const [users, setUsers] = useState<UserPage | null>(null);
  const [roleCursor, setRoleCursor] = useState<string | null>(null);
  const [userCursor, setUserCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<UserItem["approval_status"]>("approved");
  const [roleDraft, setRoleDraft] = useState<RoleDraft | null>(null);
  const [userDraft, setUserDraft] = useState<UserDraft | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Keep the latest callback without making the loaders depend on it, so a
  // parent re-render never reloads the lists.
  const signedOut = useRef(onSignedOut);
  useEffect(() => { signedOut.current = onSignedOut; }, [onSignedOut]);
  const unwrap = useCallback(<T,>(result: CallResult<T>): T | null => {
    if (result.kind === "ok") return result.data;
    if (result.kind === "signed_out") signedOut.current();
    else setLoadError(loadErrorText(result.error));
    return null;
  }, []);

  // The backend allows about 10 administrator requests a minute, so a reload
  // fetches only the two lists. Options load again only when asked (Try again).
  const reload = useCallback(async (withOptions = false) => {
    setLoadError(null);
    const [nextRoles, nextUsers, nextOptions] = await Promise.all([client.roles(roleCursor), client.users(userCursor, status), withOptions ? client.options() : Promise.resolve(null)]);
    const r = unwrap(nextRoles); const u = unwrap(nextUsers); const o = nextOptions ? unwrap(nextOptions) : null;
    if (o) setOptions(o);
    if (r) setRoles(r);
    if (u) setUsers(u);
    return { roles: r, users: u };
  }, [client, roleCursor, userCursor, status, unwrap]);

  useEffect(() => {
    let active = true;
    void client.options().then((result) => { if (active) { const value = unwrap(result); if (value) setOptions(value); } });
    return () => { active = false; };
  }, [client, unwrap]);

  useEffect(() => {
    let active = true;
    void client.roles(roleCursor).then((result) => { if (active) { const value = unwrap(result); if (value) setRoles(value); } });
    return () => { active = false; };
  }, [client, roleCursor, unwrap]);

  useEffect(() => {
    let active = true;
    void client.users(userCursor, status).then((result) => { if (active) { const value = unwrap(result); if (value) setUsers(value); } });
    return () => { active = false; };
  }, [client, userCursor, status, unwrap]);

  // Every write sends the newest policy version the server has shown.
  const policyVersion = Math.max(options?.policy_version ?? 0, roles?.policy_version ?? 0, users?.policy_version ?? 0);

  async function afterWrite<T>(result: CallResult<T>, success: string, kind: "role" | "user") {
    setSaving(false);
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "ok") {
      setNotice({ tone: "info", title: "Saved", text: success });
      setRoleDraft(null); setUserDraft(null);
      await reload();
      return;
    }
    setNotice({ tone: "danger", title: "Not saved", text: explainError(result.error) });
    if (result.error.code === "version_conflict") {
      // Stale edit: load the current record instead of overwriting it.
      const fresh = await reload();
      if (kind === "role" && roleDraft?.id) {
        const current = fresh.roles?.items.find((item) => item.id === roleDraft.id) ?? null;
        setRoleDraft(current ? draftFromRole(current) : null);
      }
      if (kind === "user" && userDraft) {
        const current = fresh.users?.items.find((item) => item.id === userDraft.user.id) ?? null;
        setUserDraft(current ? { user: current, roleId: current.role_id, scope: structuredClone(current.scope_limit), confirm: null } : null);
      }
    }
  }

  async function saveRole() {
    if (!roleDraft) return;
    setSaving(true); setNotice(null);
    const body = { name_key: roleDraft.name_key, active: roleDraft.active, capabilities: roleDraft.capabilities, grants: roleDraft.grants, expected_policy_version: policyVersion };
    const result = roleDraft.id ? await client.updateRole(roleDraft.id, { ...body, expected_version: roleDraft.version }) : await client.createRole(body);
    await afterWrite(result, `Role ${roleDraft.name_key} was saved by the server.`, "role");
  }

  async function saveUser(action: "approve" | "revoke") {
    if (!userDraft) return;
    setSaving(true); setNotice(null);
    const body = action === "revoke"
      ? { approval_status: "revoked" as const, role_id: null, scope_limit: [], expected_version: userDraft.user.version, expected_policy_version: policyVersion }
      : { approval_status: "approved" as const, role_id: userDraft.roleId, scope_limit: userDraft.scope, expected_version: userDraft.user.version, expected_policy_version: policyVersion };
    const result = await client.updateUserAccess(userDraft.user.id, body);
    await afterWrite(result, action === "revoke" ? `Access for ${userDraft.user.email} was revoked by the server.` : `Access for ${userDraft.user.email} was saved by the server.`, "user");
  }

  const roleName = (id: string | null) => roles?.items.find((item) => item.id === id)?.name_key ?? (id ? "Unknown role" : "No role");

  const body = (
    <>
      {notice ? <Alert tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}><AlertTitle>{notice.title}</AlertTitle><p>{notice.text}</p></Alert> : null}
      {loadError ? <Alert tone="danger" role="alert"><AlertTitle>Could not load</AlertTitle><p>{loadError}</p><button type="button" className={`${secondary} mt-2`} onClick={() => void reload(true)}>Try again</button></Alert> : null}
      {!options || !roles || !users ? <p role="status" className="text-sm text-[var(--gsr-muted)]">Loading access settings.</p> : tab === "requests" || tab === "preapprovals" ? (
        tab === "requests"
          ? <RequestsPanel client={client} options={options} roles={roles.items} policyVersion={policyVersion} onSignedOut={onSignedOut} onSaved={() => void reload()} />
          : <PreapprovalPanel client={client} options={options} roles={roles.items} policyVersion={policyVersion} onSignedOut={onSignedOut} onSaved={() => void reload()} />
      ) : tab === "staff" ? (
        <StaffMapping client={client} users={users.items} onSignedOut={onSignedOut} onSaved={() => void reload()} />
      ) : tab === "roles" ? (
        <section aria-label="Roles" className="flex flex-col gap-3">
          {roleDraft ? <RoleForm key={`${roleDraft.id ?? "new"}-${roleDraft.version}`} draft={roleDraft} options={options} saving={saving} onChange={setRoleDraft} onSave={() => void saveRole()} onCancel={() => setRoleDraft(null)} />
            : <button type="button" className={`${primary} self-start`} onClick={() => { setNotice(null); setRoleDraft(draftFromRole(null)); }}>New role</button>}
          {roles.items.length === 0 ? <p className="text-sm text-[var(--gsr-muted)]">No roles on this page.</p> : (
            <ul className="flex flex-col gap-2">
              {roles.items.map((role) => (
                <li key={role.id} className="flex flex-col gap-2 rounded-xl border border-[var(--gsr-border)] bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-[var(--gsr-text)]">{role.name_key}</p>
                    <Badge tone={role.active ? "good" : "neutral"}>{role.active ? "Active" : "Inactive"}</Badge>
                    <button type="button" className={`${secondary} ml-auto`} onClick={() => { setNotice(null); setRoleDraft(draftFromRole(role)); }}>Edit {role.name_key}</button>
                  </div>
                  <p className="text-sm text-[var(--gsr-muted)]">Abilities: {role.capabilities.length ? role.capabilities.join(", ") : "none"}</p>
                  <GrantList grants={role.grants} empty="No data access." />
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-3">
            <button type="button" className={secondary} disabled={!roleCursor} onClick={() => setRoleCursor(null)}>First page</button>
            <button type="button" className={secondary} disabled={!roles.next_cursor} onClick={() => setRoleCursor(roles.next_cursor ?? null)}>Next page</button>
          </div>
        </section>
      ) : (
        <section aria-label="People" className="flex flex-col gap-3">
          <label className="flex max-w-xs flex-col gap-1 text-sm font-medium text-[var(--gsr-text)]">
            Status
            <select className="min-h-[44px] rounded-lg border border-[var(--gsr-border)] bg-white px-3 text-[var(--gsr-text)]" value={status}
              onChange={(event) => { setUserCursor(null); setUserDraft(null); setStatus(event.target.value as UserItem["approval_status"]); }}>
              {STATUSES.map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
            </select>
          </label>
          {userDraft ? <UserForm draft={userDraft} roles={roles.items} options={options} saving={saving} onChange={setUserDraft} onSave={(action) => void saveUser(action)} onCancel={() => setUserDraft(null)} /> : null}
          {users.items.length === 0 ? <p className="text-sm text-[var(--gsr-muted)]">No people with this status on this page.</p> : (
            <ul className="flex flex-col gap-2">
              {users.items.map((user) => (
                <li key={user.id} className="flex flex-col gap-2 rounded-xl border border-[var(--gsr-border)] bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-[var(--gsr-text)]">{user.email}</p>
                    {user.display_name ? <p className="text-sm text-[var(--gsr-muted)]">{user.display_name}</p> : null}
                    <Badge>{user.approval_status}</Badge>
                    <button type="button" className={`${secondary} ml-auto`}
                      onClick={() => { setNotice(null); setUserDraft({ user, roleId: user.role_id, scope: structuredClone(user.scope_limit), confirm: null }); }}>
                      Edit access for {user.email}
                    </button>
                  </div>
                  <p className="text-sm text-[var(--gsr-muted)]">Role: {roleName(user.role_id)}</p>
                  <GrantList grants={user.scope_limit} empty="No data access." />
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-3">
            <button type="button" className={secondary} disabled={!userCursor} onClick={() => setUserCursor(null)}>First page</button>
            <button type="button" className={secondary} disabled={!users.next_cursor} onClick={() => setUserCursor(users.next_cursor ?? null)}>Next page</button>
          </div>
        </section>
      )}
    </>
  );

  if (embedded) return body;

  return (
    <SettingsFrame
      title="Access settings"
      navLabel="Access settings sections"
      items={TABS.map(([name, label]) => ({
        id: name,
        label,
        active: tab === name,
        onSelect: () => { setNotice(null); setTab(name); },
      }))}
      otherLink={{ href: "/admin/settings", label: "App settings" }}
    >
      {body}
    </SettingsFrame>
  );
}
