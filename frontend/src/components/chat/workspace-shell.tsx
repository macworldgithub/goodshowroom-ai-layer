"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Badge } from "../ui/badge";
import { SavedChatList, type SavedChatListProps } from "./saved-chat-list";

export type ChatMode = "saved" | "temporary";

// Fixed privacy text from the approved UI/UX guidelines. It never comes from the API.
const MODE_NOTICE: Record<ChatMode, string> = {
  saved: "Saved chats can be reviewed by administrators.",
  temporary: "This chat is not saved in your history and cannot be reviewed later by an administrator. Your usual data permissions still apply.",
};

export type WorkspaceShellProps = {
  mode: ChatMode;
  /** Plain text for the active site or scope. Empty means no scope is selected. */
  scopeLabel: string | null;
  /** The signed-in person's label, for example an email. Optional. */
  accountLabel?: string;
  chats: SavedChatListProps["chats"];
  activeChatId?: string | null;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onSignOut?: () => void;
  /** Extra sidebar footer links, such as Access settings for administrators. */
  headerActions?: ReactNode;
  /** The conversation area. */
  children: ReactNode;
  /** The composer. It stays at the bottom, clear of the content and the on-screen keyboard. */
  composer: ReactNode;
  /** Center the greeting and composer when a chat has no turns yet (Claude-style). */
  centered?: boolean;
};

const FOCUSABLE = "a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Page layout for the chat: a sidebar on wide screens, a sheet on narrow screens, a header with
 * the mode and scope, a scrolling conversation and a composer slot. It holds no chat data and
 * writes nothing to browser storage.
 */
/**
 * Short scope line. One or two sites show by name. More sites collapse to a
 * count, and the full list opens in a small panel, so the header stays one line.
 */
function ScopeSummary({ label }: { label: string | null }) {
  const sites = label ? label.split(", ") : [];
  if (sites.length <= 2) {
    return <p className="truncate text-sm text-[var(--gsr-muted)]" data-testid="scope-label">{label ? `Scope: ${label}` : "No scope selected"}</p>;
  }
  return (
    <details className="relative text-sm">
      <summary data-testid="scope-label"
        className="flex min-h-[32px] cursor-pointer list-none items-center gap-1 rounded-lg border border-[var(--gsr-border)] px-2.5 text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]">
        Scope: {sites.length} sites <span aria-hidden="true" className="text-xs text-[var(--gsr-muted)]">▾</span>
      </summary>
      <ul aria-label="Sites in your scope"
        className="absolute top-full left-0 z-20 mt-1 max-h-72 w-64 overflow-y-auto rounded-xl border border-[var(--gsr-border)] bg-[var(--gsr-card)] p-2 shadow-lg">
        {sites.map((site) => <li key={site} className="rounded-md px-2 py-1.5 text-sm text-[var(--gsr-text)]">{site}</li>)}
      </ul>
    </details>
  );
}

export function WorkspaceShell({ mode, scopeLabel, accountLabel, chats, activeChatId, onSelectChat, onNewChat, onSignOut, headerActions, children, composer, centered = false }: WorkspaceShellProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const menuContainer = useRef<HTMLDivElement>(null);

  const wasOpen = useRef(false);

  // Focus moves into the sheet when it opens and returns to the Menu button when it closes.
  useEffect(() => {
    if (sheetOpen) sheet.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = sheetOpen;
  }, [sheetOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (menuContainer.current && !menuContainer.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const closeSheet = () => setSheetOpen(false);

  function onSheetKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeSheet();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(sheet.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  const list = (onNavigate?: () => void) => (
    <SavedChatList chats={chats} activeId={activeIdOrNull(activeChatId)} onSelect={onSelectChat} onNewChat={onNewChat} onNavigate={onNavigate} />
  );

  const displayAccount = accountLabel ?? "Account";
  const sidebarFooter = (headerActions || accountLabel || onSignOut) ? (
    <div ref={menuContainer} className="relative mt-auto border-t border-[var(--gsr-border)] pt-2">
      {menuOpen ? (
        <div
          role="menu"
          aria-label="Account and settings"
          className="absolute right-0 bottom-full left-0 z-30 mb-2 flex flex-col gap-0.5 rounded-xl border border-[var(--gsr-border)] bg-[var(--gsr-page)] p-1.5 shadow-lg"
        >
          {accountLabel ? (
            <p className="truncate px-3 py-1.5 text-xs font-medium text-[var(--gsr-muted)]">{accountLabel}</p>
          ) : null}
          {headerActions ? (
            <div className="flex flex-col gap-0.5" onClick={() => setMenuOpen(false)}>
              {headerActions}
            </div>
          ) : null}
          {headerActions && onSignOut ? <div className="my-1 border-t border-[var(--gsr-border)]" /> : null}
          {onSignOut ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setMenuOpen(false); onSignOut(); }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 16H4.5A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4H8" />
                <path d="M13 13.5 16.5 10 13 6.5" />
                <path d="M16.5 10H8" />
              </svg>
              Sign out
            </button>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        aria-label={`Account menu${accountLabel ? `: ${accountLabel}` : ""}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--gsr-accent)] text-xs font-semibold text-white">
            {displayAccount.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate text-sm font-medium text-[var(--gsr-text)]">{displayAccount}</span>
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 text-[var(--gsr-muted)] transition-transform ${menuOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 8 4 4 4-4" />
        </svg>
      </button>
    </div>
  ) : null;

  return (
    <div className="flex h-dvh w-full bg-[var(--gsr-page)] text-[var(--gsr-text)]">
      <aside aria-label="Chat navigation" className="hidden w-64 shrink-0 flex-col gap-4 border-r border-[var(--gsr-border)] bg-[var(--gsr-rail)] p-3 md:flex">
        <p className="px-2 pt-1 text-base font-semibold text-[var(--gsr-text)]">Good Showroom AI</p>
        {list()}
        {sidebarFooter}
      </aside>

      {sheetOpen ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-[var(--gsr-text)]/50" aria-hidden="true" onClick={closeSheet} />
          <div
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-label="Chat menu"
            onKeyDown={onSheetKeyDown}
            className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-4 bg-[var(--gsr-rail)] p-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-base font-semibold">Good Showroom AI</p>
              <button
                type="button"
                onClick={closeSheet}
                className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]"
              >
                Close menu
              </button>
            </div>
            {list(closeSheet)}
            {sidebarFooter}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
          <button
            ref={opener}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--gsr-border)] px-3 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] md:hidden"
          >
            Menu
          </button>
          <Badge data-testid="mode-label">{mode === "saved" ? "Saved chat" : "Temporary chat"}</Badge>
          <ScopeSummary label={scopeLabel} />
          <p className="ml-auto hidden text-xs text-[var(--gsr-muted)] sm:block" data-testid="mode-notice">{MODE_NOTICE[mode]}</p>
        </header>

        {centered ? (
          <main aria-label="Conversation" tabIndex={-1} className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-6">
            <div className="flex w-full max-w-2xl flex-col gap-6">
              {children}
              {composer}
              <p className="text-center text-xs text-[var(--gsr-muted)]">Answers use only data you are allowed to see. Numbers are checked before they are shown.</p>
            </div>
          </main>
        ) : (
          <>
            <main aria-label="Conversation" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-4">
              <div className="mx-auto w-full max-w-3xl">{children}</div>
            </main>

            {/* The composer floats over the end of the conversation, like a card. */}
            <footer className="relative bg-gradient-to-t from-[var(--gsr-page)] via-[var(--gsr-page)] to-transparent px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="mx-auto -mt-6 w-full max-w-3xl">{composer}</div>
              <p className="mx-auto mt-2 max-w-3xl text-center text-xs text-[var(--gsr-muted)]">Answers use only data you are allowed to see. Numbers are checked before they are shown.</p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

function activeIdOrNull(value?: string | null): string | null {
  return value ?? null;
}
