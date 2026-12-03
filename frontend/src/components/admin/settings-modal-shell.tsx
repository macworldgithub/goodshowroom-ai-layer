"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { loadOwnAccess, type OwnAccess } from "../../lib/access-client";
import { createAdminClient, type AdminClient } from "../../lib/admin-client";
import { renewLogin, useLoginRenewal } from "../../lib/login-renewal";
import { AccessAdmin, type AccessTab } from "./access-admin";
import { SettingsAdmin } from "./settings-admin";
import type { SettingsSection } from "./settings-sections";

export type { SettingsSection };

type NavEntry = {
  id: SettingsSection;
  label: string;
  capability: "manage_access" | "manage_settings";
};

const NAV_ENTRIES: readonly NavEntry[] = [
  { id: "roles", label: "Roles", capability: "manage_access" },
  { id: "people", label: "People", capability: "manage_access" },
  { id: "requests", label: "Requests", capability: "manage_access" },
  { id: "preapprovals", label: "Preapprovals", capability: "manage_access" },
  { id: "staff", label: "Staff mapping", capability: "manage_access" },
  { id: "app", label: "App settings", capability: "manage_settings" },
];

type View =
  | { kind: "loading" }
  | { kind: "signed_out" }
  | { kind: "denied" }
  | { kind: "problem" }
  | { kind: "allowed"; access: OwnAccess };

type Props = {
  initialSection?: SettingsSection;
  isModal: boolean;
  dependencies?: {
    load?: typeof loadOwnAccess;
    client?: AdminClient;
    renew?: () => Promise<boolean>;
  };
};

/**
 * Claude-style Settings modal (via @modal/(.)settings) and standalone /settings fallback.
 * Enforces capability checks from `/me`, supports search filtering, Escape/backdrop close,
 * and uses the light lime/sage palette.
 */
export function SettingsModalShell({ initialSection = "roles", isModal, dependencies = {} }: Props) {
  const router = useRouter();
  const load = dependencies.load ?? loadOwnAccess;
  const client = useMemo(() => dependencies.client ?? createAdminClient(), [dependencies.client]);
  const renew = dependencies.renew ?? renewLogin;

  const [view, setView] = useState<View>({ kind: "loading" });
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [search, setSearch] = useState("");

  useLoginRenewal(view.kind === "allowed", renew);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const result = await load();
      if (result.kind === "error" && result.error.code === "authorization_unavailable" && await renew()) return load();
      return result;
    };
    void check().then((result) => {
      if (!active) return;
      if (result.kind === "signed_out") setView({ kind: "signed_out" });
      else if (result.kind === "error") setView({ kind: "problem" });
      else if (
        result.access.access_status === "approved" &&
        (result.access.capabilities.includes("manage_access") || result.access.capabilities.includes("manage_settings"))
      ) {
        setView({ kind: "allowed", access: result.access });
      } else {
        setView({ kind: "denied" });
      }
    });
    return () => { active = false; };
  }, [load, renew]);

  const closeModal = useCallback(() => {
    if (isModal) router.back();
  }, [isModal, router]);

  useEffect(() => {
    if (!isModal) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeModal();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isModal, closeModal]);

  const allowedEntries = useMemo(() => {
    if (view.kind !== "allowed") return [];
    return NAV_ENTRIES.filter((entry) => view.access.capabilities.includes(entry.capability));
  }, [view]);

  const activeEntry = useMemo(() => {
    if (allowedEntries.length === 0) return null;
    return allowedEntries.find((entry) => entry.id === section) ?? allowedEntries[0];
  }, [allowedEntries, section]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? allowedEntries.filter((entry) => entry.label.toLowerCase().includes(q)) : allowedEntries;
  }, [allowedEntries, search]);

  const accessEntries = filteredEntries.filter((entry) => entry.capability === "manage_access");
  const appEntries = filteredEntries.filter((entry) => entry.capability === "manage_settings");

  function selectSection(id: SettingsSection) {
    setSection(id);
    router.replace(`/settings/${id}`, { scroll: false });
  }

  const closeControl = isModal ? (
    <button
      type="button"
      aria-label="Close settings"
      onClick={closeModal}
      className="flex h-10 w-10 items-center justify-center rounded-lg text-lg text-[#52525B] hover:bg-[#ECFCCB] hover:text-[#3F6212] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D]"
    >
      ✕
    </button>
  ) : (
    <Link
      href="/"
      aria-label="Close settings"
      className="flex h-10 w-10 items-center justify-center rounded-lg text-lg text-[#52525B] hover:bg-[#ECFCCB] hover:text-[#3F6212] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D]"
    >
      ✕
    </Link>
  );

  const navItemClass = (active: boolean) =>
    `flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D] ${
      active
        ? "bg-[#ECFCCB] font-semibold text-[#3F6212]"
        : "font-medium text-[#18181B] hover:bg-[#ECFCCB]/70 hover:text-[#3F6212]"
    }`;

  const modalWindow = (
    <div
      role={isModal ? "dialog" : undefined}
      aria-modal={isModal ? "true" : undefined}
      aria-label="Settings"
      onClick={(event) => event.stopPropagation()}
      className="flex h-[min(85dvh,46rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#E2E5E3] bg-[#FAFAFA] text-[#18181B] shadow-2xl"
    >
      <header className="flex items-center justify-between border-b border-[#E2E5E3] px-6 py-3.5">
        <h1 className="text-lg font-semibold tracking-tight text-[#18181B]">Settings</h1>
        {closeControl}
      </header>

      {view.kind !== "allowed" ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-4 p-8">
          <p role={view.kind === "loading" ? "status" : "alert"} className="text-sm text-[#52525B]">
            {view.kind === "loading"
              ? "Checking your access."
              : view.kind === "signed_out"
                ? "Please sign in first."
                : view.kind === "denied"
                  ? "You do not have permission to view settings."
                  : "Access could not be checked. Try again later."}
          </p>
          {view.kind !== "loading" ? (
            isModal ? (
              <button
                type="button"
                onClick={closeModal}
                className="min-h-[44px] rounded-lg border border-[#E2E5E3] px-4 text-sm font-medium text-[#18181B] hover:bg-[#ECFCCB] hover:text-[#3F6212]"
              >
                Back to chat
              </button>
            ) : (
              <Link href="/" className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E2E5E3] px-4 text-sm font-medium text-[#18181B] hover:bg-[#ECFCCB] hover:text-[#3F6212]">
                Go to the home page
              </Link>
            )
          ) : null}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="flex w-full shrink-0 flex-col gap-3 border-b border-[#E2E5E3] bg-[#F1F3F2] p-3 md:w-60 md:border-r md:border-b-0">
            <div className="relative">
              <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-[#52525B]">⌕</span>
              <input
                type="search"
                aria-label="Search settings"
                placeholder="Search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-[#E2E5E3] bg-[#FAFAFA] pr-3 pl-8 text-sm text-[#18181B] placeholder:text-[#52525B] focus:border-[#65A30D] focus:outline-none"
              />
            </div>

            <nav aria-label="Settings sections" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              {accessEntries.length > 0 ? (
                <div role="tablist" aria-label="Access settings sections" className="flex flex-wrap gap-1 md:flex-col">
                  {accessEntries.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={activeEntry?.id === entry.id}
                      className={navItemClass(activeEntry?.id === entry.id)}
                      onClick={() => selectSection(entry.id)}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {accessEntries.length > 0 && appEntries.length > 0 ? (
                <div className="my-2 border-t border-[#E2E5E3]" />
              ) : null}

              {appEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={activeEntry?.id === entry.id}
                  className={navItemClass(activeEntry?.id === entry.id)}
                  onClick={() => selectSection(entry.id)}
                >
                  {entry.label}
                </button>
              ))}

              {filteredEntries.length === 0 ? (
                <p className="px-3 py-2 text-xs text-[#52525B]">No matching settings.</p>
              ) : null}
            </nav>
          </aside>

          <div className="min-h-0 flex-1 overflow-y-auto bg-[#FAFAFA] p-6">
            <div className="flex flex-col gap-4">
              {activeEntry?.id === "app" ? (
                <SettingsAdmin embedded client={client} onSignedOut={() => setView({ kind: "signed_out" })} />
              ) : activeEntry ? (
                <AccessAdmin
                  embedded
                  controlledTab={activeEntry.id as AccessTab}
                  client={client}
                  onSignedOut={() => setView({ kind: "signed_out" })}
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div
        data-testid="settings-modal-backdrop"
        onClick={closeModal}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      >
        {modalWindow}
      </div>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAFAFA] p-4">
      {modalWindow}
    </main>
  );
}
