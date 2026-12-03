"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadErrorText } from "../../lib/api-call";
import type { AdminClient, SettingsData, SiteSetting } from "../../lib/admin-client";
import { Alert, AlertTitle } from "../ui/alert";
import { explainError } from "./access-admin";
import { SettingsFrame } from "./settings-frame";

const primary = "min-h-[44px] rounded-lg bg-[var(--gsr-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--gsr-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:bg-[var(--gsr-border)] disabled:text-[var(--gsr-muted)]";
const secondary = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] px-4 text-sm font-medium text-[var(--gsr-text)] bg-[var(--gsr-card)] hover:bg-[var(--gsr-rail)] hover:border-[var(--gsr-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]";
const ZONE = /^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/;

type Site = SiteSetting["sites"][number];
type Notice = { tone: "info" | "danger"; title: string; text: string } | null;

/**
 * Approved app settings. Only a site's reporting time zone and its alias list
 * can change, and an alias can only be removed. Retention and disclosure have no
 * approved values, so they are shown but cannot be edited.
 */
export function SettingsAdmin({ client, onSignedOut, embedded = false }: { client: AdminClient; onSignedOut: () => void; embedded?: boolean }) {
  const [data, setData] = useState<SettingsData | null>(null);
  const [draft, setDraft] = useState<Site[] | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Latest callback, without making the loaders depend on it (no reload on parent re-render).
  const signedOut = useRef(onSignedOut);
  useEffect(() => { signedOut.current = onSignedOut; }, [onSignedOut]);

  const load = useCallback(async () => {
    const result = await client.settings();
    if (result.kind === "signed_out") { signedOut.current(); return null; }
    if (result.kind === "error") { setLoadError(loadErrorText(result.error)); return null; }
    setLoadError(null); setData(result.data); setDraft(null); setReviewing(false);
    return result.data;
  }, [client]);

  useEffect(() => {
    let active = true;
    void client.settings().then((result) => {
      if (!active) return;
      if (result.kind === "signed_out") signedOut.current();
      else if (result.kind === "error") setLoadError(loadErrorText(result.error));
      else setData(result.data);
    });
    return () => { active = false; };
  }, [client]);

  const siteItem = data?.settings.find((item) => item.setting.setting_id === "sites") ?? null;
  const saved = siteItem?.setting.setting_id === "sites" ? siteItem.setting.sites : [];
  const sites = draft ?? saved;
  const zoneProblems = sites.flatMap((site) => site.timezone && !ZONE.test(site.timezone) ? [`${site.site_id}: use a time zone name such as Australia/Melbourne.`] : []);
  const changed = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const hasRetention = data?.settings.some((item) => item.setting.setting_id === "retention");

  const edit = (id: string, patch: Partial<Site>) => { setReviewing(false); setNotice(null); setDraft(sites.map((site) => site.site_id === id ? { ...site, ...patch } : site)); };

  async function save() {
    if (!data || !siteItem || !draft) return;
    setBusy(true); setNotice(null);
    const result = await client.saveSettings({
      expected_policy_version: data.policy_version,
      expected_version: siteItem.version,
      setting: { setting_id: "sites", sites: draft.map((site) => ({ site_id: site.site_id, aliases: site.aliases, timezone: site.timezone || null })) },
    });
    setBusy(false);
    if (result.kind === "signed_out") { onSignedOut(); return; }
    if (result.kind === "ok") {
      setData(result.data); setDraft(null); setReviewing(false);
      setNotice({ tone: "info", title: "Saved", text: "The server confirmed the save and recorded it in the audit log." });
      return;
    }
    setNotice({ tone: "danger", title: "Not saved", text: explainError(result.error) });
    // A stale edit loads the current values instead of overwriting them.
    if (result.error.code === "version_conflict" || result.error.code === "policy_changed") await load();
  }

  const body = (
    <>
      {notice ? <Alert tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}><AlertTitle>{notice.title}</AlertTitle><p>{notice.text}</p></Alert> : null}
      {loadError ? <Alert tone="danger" role="alert"><AlertTitle>Could not load</AlertTitle><p>{loadError}</p><button type="button" className={`${secondary} mt-2`} onClick={() => void load()}>Try again</button></Alert> : null}
      {!data ? (loadError ? null : <p role="status" className="text-sm text-[var(--gsr-muted)]">Loading settings.</p>) : (
        <>
          <section aria-label="Sites" className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-[var(--gsr-text)]">Sites</h2>
            {sites.length === 0 ? <p className="text-sm text-[var(--gsr-muted)]">No site is available for you to manage.</p> : sites.map((site) => (
              <div key={site.site_id} className="flex flex-col gap-3 rounded-xl border border-[var(--gsr-border)] bg-white p-4">
                <p className="font-semibold text-[var(--gsr-text)]">{site.site_id}</p>
                <label className="flex max-w-sm flex-col gap-1 text-sm font-medium text-[var(--gsr-text)]">
                  Reporting time zone for {site.site_id}
                  <input className="min-h-[44px] rounded-lg border border-[var(--gsr-border)] bg-[var(--gsr-page)] px-3 text-[var(--gsr-text)]" value={site.timezone ?? ""} maxLength={100} placeholder="Not set"
                    onChange={(event) => edit(site.site_id, { timezone: event.target.value.trim() || null })} />
                </label>
                {site.aliases.length ? (
                  <fieldset className="rounded-lg border border-[var(--gsr-border)] p-3">
                    <legend className="px-1 text-sm font-semibold text-[var(--gsr-text)]">Names matched to this site</legend>
                    {site.aliases.map((alias) => (
                      <label key={alias} className="flex min-h-[44px] items-center gap-2 text-sm text-[var(--gsr-text)]">
                        <input type="checkbox" className="h-4 w-4 accent-[var(--gsr-accent)]" checked onChange={() => edit(site.site_id, { aliases: site.aliases.filter((item) => item !== alias) })} />
                        Keep {alias}
                      </label>
                    ))}
                  </fieldset>
                ) : <p className="text-sm text-[var(--gsr-muted)]">No alias names.</p>}
              </div>
            ))}
            {zoneProblems.length ? <Alert tone="warning" role="alert"><AlertTitle>Fix these before saving</AlertTitle><ul className="list-disc pl-5">{zoneProblems.map((item) => <li key={item}>{item}</li>)}</ul></Alert> : null}
            {reviewing && changed && !zoneProblems.length ? (
              <Alert role="status"><AlertTitle>Review before saving</AlertTitle>
                <p className="text-sm">Reporting periods use these time zones. Removed names no longer match a site. The change takes effect only after the server confirms the save.</p>
              </Alert>
            ) : null}
            {sites.length ? (
              <div className="flex gap-3">
                {reviewing && changed && !zoneProblems.length
                  ? <button type="button" className={primary} disabled={busy} onClick={() => void save()}>{busy ? "Saving" : "Confirm and save"}</button>
                  : <button type="button" className={primary} disabled={!changed || zoneProblems.length > 0} onClick={() => setReviewing(true)}>Review changes</button>}
                {draft ? <button type="button" className={secondary} onClick={() => { setDraft(null); setReviewing(false); }}>Cancel</button> : null}
              </div>
            ) : null}
          </section>
          <section aria-label="Not available yet" className="flex flex-col gap-2 rounded-xl border border-[var(--gsr-border)] bg-[var(--gsr-rail)] p-4">
            <h2 className="text-lg font-semibold text-[var(--gsr-text)]">Not available yet</h2>
            <p className="text-sm text-[var(--gsr-muted)]">These values have no approved policy. They cannot be changed here.</p>
            <ul className="list-disc pl-5 text-sm text-[var(--gsr-muted)]">
              {hasRetention ? <li>Data retention periods: not set.</li> : null}
              <li>Small-group disclosure: off, so some breakdowns stay hidden.</li>
            </ul>
          </section>
        </>
      )}
    </>
  );

  if (embedded) return body;

  return (
    <SettingsFrame
      title="App settings"
      navLabel="App settings sections"
      items={[{ id: "sites", label: "Sites & policy", active: true, onSelect: () => {} }]}
      otherLink={{ href: "/admin/access", label: "Access settings" }}
    >
      {body}
    </SettingsFrame>
  );
}
