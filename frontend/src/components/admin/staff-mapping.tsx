"use client";

import { useState } from "react";
import type { AdminClient, AdminOptions, OptionsQuery, UserItem } from "../../lib/admin-client";
import { Alert, AlertTitle } from "../ui/alert";
import { explainError } from "./access-admin";

const primary = "min-h-[44px] rounded-lg bg-[var(--gsr-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--gsr-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]";
const secondary = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] px-4 text-sm font-medium text-[var(--gsr-text)] bg-[var(--gsr-card)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]";
const field = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] bg-white px-3";
const NAME = /^[\p{L}\p{N} .'-]{1,100}$/u;

type Target = { dataset: OptionsQuery["dataset"]; site: string };
type Notice = { tone: "info" | "danger"; title: string; text: string } | null;

/** Targets a person can be mapped to: only the sites in their own "assigned records" grants. */
function targetsOf(user: UserItem): Target[] {
  const seen = new Set<string>();
  const out: Target[] = [];
  for (const grant of user.scope_limit) {
    if (grant.record_mode !== "assigned") continue;
    for (const site of grant.sites) {
      const key = `${grant.dataset}/${site}`;
      if (!seen.has(key)) { seen.add(key); out.push({ dataset: grant.dataset, site }); }
    }
  }
  return out;
}

/**
 * Links an approved person to one verified staff record. The server lists the
 * staff, checks that exactly one record matches, and decides who may be mapped.
 * This screen only offers server choices, asks for confirmation, and shows
 * success after the server saves.
 */
export function StaffMapping({ client, users, onSignedOut, onSaved }: {
  client: AdminClient; users: UserItem[]; onSignedOut: () => void; onSaved: () => void;
}) {
  const people = users.filter((user) => user.approval_status === "approved" && targetsOf(user).length > 0);
  const [userId, setUserId] = useState("");
  const [targetKey, setTargetKey] = useState("");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<AdminOptions | null>(null);
  const [handle, setHandle] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const user = people.find((item) => item.id === userId) ?? null;
  const targets = user ? targetsOf(user) : [];
  const target = targets.find((item) => `${item.dataset}/${item.site}` === targetKey) ?? null;
  const current = user && target ? user.mappings.find((item) => item.dataset === target.dataset) ?? null : null;
  const chosen = found?.staff.find((item) => item.handle === handle) ?? null;
  const validName = NAME.test(search.trim());

  const clearChoice = () => { setFound(null); setHandle(""); setReviewing(false); };

  async function find() {
    if (!target || !validName) return;
    setBusy(true); setNotice(null); clearChoice();
    const result = await client.options({ ...target, staff_name: search.trim() });
    setBusy(false);
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "error") { setNotice({ tone: "danger", title: "Could not search", text: result.error.message }); return; }
    setFound(result.data);
  }

  async function save() {
    if (!user || !target || !found || !chosen) return;
    setBusy(true); setNotice(null);
    const result = await client.mapStaff(user.id, target.dataset, {
      expected_policy_version: found.policy_version,
      expected_version: current?.version ?? null,
      site: target.site,
      staff_handle: chosen.handle,
    });
    setBusy(false);
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "ok") {
      setNotice({ tone: "info", title: "Saved", text: `${user.email} is now linked to ${chosen.name} for ${target.site}. The server confirmed the save.` });
      clearChoice(); setSearch(""); onSaved();
      return;
    }
    setNotice({ tone: "danger", title: "Not saved", text: explainError(result.error) });
    // A stale version or policy: reload the people list and start the search again.
    if (result.error.code === "version_conflict" || result.error.code === "policy_changed") { clearChoice(); onSaved(); }
  }

  return (
    <section aria-label="Staff mapping" className="flex flex-col gap-4">
      <p className="text-sm text-slate-700">Link a person who sees assigned records to one staff record in the lead data. A name alone is never proof. Save is possible only after you pick a staff record that the server lists.</p>
      {notice ? <Alert tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}><AlertTitle>{notice.title}</AlertTitle><p>{notice.text}</p></Alert> : null}
      {people.length === 0 ? <p className="text-sm text-slate-700">No approved person has an assigned-records grant on this page.</p> : (
        <>
          <label className="flex max-w-md flex-col gap-1 text-sm font-medium">
            Person
            <select className={field} value={userId} onChange={(event) => { setUserId(event.target.value); setTargetKey(""); clearChoice(); setNotice(null); }}>
              <option value="">Choose a person</option>
              {people.map((item) => <option key={item.id} value={item.id}>{item.email}</option>)}
            </select>
          </label>
          {user ? (
            <label className="flex max-w-md flex-col gap-1 text-sm font-medium">
              Dataset and site
              <select className={field} value={targetKey} onChange={(event) => { setTargetKey(event.target.value); clearChoice(); setNotice(null); }}>
                <option value="">Choose a site</option>
                {targets.map((item) => <option key={`${item.dataset}/${item.site}`} value={`${item.dataset}/${item.site}`}>{item.dataset} / {item.site}</option>)}
              </select>
            </label>
          ) : null}
          {user && target ? (
            <>
              <p className="text-sm text-slate-700">{current ? `A mapping exists for this dataset (version ${current.version}, site ${current.site}). Saving replaces it only with the same staff record.` : "No mapping exists for this dataset yet."}</p>
              <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void find(); }}>
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Staff name
                  <input className={field} value={search} maxLength={100} onChange={(event) => { setSearch(event.target.value); clearChoice(); }} />
                </label>
                <button type="submit" className={`${secondary} self-start`} disabled={busy || !validName}>Search staff</button>
              </form>
              {found && !found.staff_available ? <p role="status" className="text-sm text-slate-700">The staff directory is not available for this dataset. No mapping can be saved.</p> : null}
              {found && found.staff_available && found.staff.length === 0 ? <p role="status" className="text-sm text-slate-700">No staff record matches. Check the name and try again.</p> : null}
              {found && found.staff.length > 0 ? (
                <fieldset className="flex flex-col gap-1 rounded-lg border border-slate-300 p-3">
                  <legend className="px-1 text-sm font-semibold">Matching staff</legend>
                  {found.staff.map((item) => (
                    <label key={item.handle} className="flex min-h-[44px] items-center gap-2 text-sm">
                      <input type="radio" name="staff" className="h-4 w-4" checked={handle === item.handle} onChange={() => { setHandle(item.handle); setReviewing(false); }} />
                      {item.name}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {chosen && reviewing ? (
                <Alert role="status"><AlertTitle>Review before saving</AlertTitle>
                  <p className="text-sm">Link {user.email} to staff record &quot;{chosen.name}&quot; for site {target.site} in {target.dataset}. This person will then see only the records assigned to that staff record. The server checks the match again when you save.</p>
                </Alert>
              ) : null}
              <div className="flex gap-3">
                {reviewing && chosen
                  ? <button type="button" className={primary} disabled={busy} onClick={() => void save()}>{busy ? "Saving" : "Confirm and save"}</button>
                  : <button type="button" className={primary} disabled={!chosen} onClick={() => setReviewing(true)}>Review mapping</button>}
              </div>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
