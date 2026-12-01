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
  /** Extra header links, such as Access settings for administrators. */
  headerActions?: ReactNode;
  /** The conversation area. */
  children: ReactNode;
  /** The composer. It stays at the bottom, clear of the content and the on-screen keyboard. */
  composer: ReactNode;
};

const FOCUSABLE = "a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Page layout for the chat: a sidebar on wide screens, a sheet on narrow screens, a header with
 * the mode and scope, a scrolling conversation and a composer slot. It holds no chat data and
 * writes nothing to browser storage.
 */
export function WorkspaceShell({ mode, scopeLabel, accountLabel, chats, activeChatId, onSelectChat, onNewChat, onSignOut, headerActions, children, composer }: WorkspaceShellProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const wasOpen = useRef(false);

  // Focus moves into the sheet when it opens and returns to the Menu button when it closes.
  useEffect(() => {
    if (sheetOpen) sheet.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = sheetOpen;
  }, [sheetOpen]);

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
    <SavedChatList chats={chats} activeId={activeChatId} onSelect={onSelectChat} onNewChat={onNewChat} onNavigate={onNavigate} />
  );

  return (
    <div className="flex h-dvh w-full bg-slate-50 text-slate-900">
      <aside aria-label="Chat navigation" className="hidden w-72 shrink-0 flex-col gap-4 border-r border-slate-200 bg-white p-4 md:flex">
        <p className="text-base font-semibold">Good Showroom AI</p>
        {list()}
      </aside>

      {sheetOpen ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-900/50" aria-hidden="true" onClick={closeSheet} />
          <div
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-label="Chat menu"
            onKeyDown={onSheetKeyDown}
            className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-4 bg-white p-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-base font-semibold">Good Showroom AI</p>
              <button
                type="button"
                onClick={closeSheet}
                className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                Close menu
              </button>
            </div>
            {list(closeSheet)}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-4 py-2">
          <button
            ref={opener}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 md:hidden"
          >
            Menu
          </button>
          <Badge data-testid="mode-label">{mode === "saved" ? "Saved chat" : "Temporary chat"}</Badge>
          <p className="text-sm text-slate-700" data-testid="scope-label">
            {scopeLabel ? `Scope: ${scopeLabel}` : "No scope selected"}
          </p>
          <div className="ml-auto flex items-center gap-3">
            {headerActions}
            {accountLabel ? <p className="max-w-[40vw] truncate text-sm text-slate-600">{accountLabel}</p> : null}
            {onSignOut ? (
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] rounded-lg px-3 text-sm font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                Sign out
              </button>
            ) : null}
          </div>
          <p className="basis-full text-xs text-slate-600" data-testid="mode-notice">{MODE_NOTICE[mode]}</p>
        </header>

        <main aria-label="Conversation" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto w-full max-w-3xl">{children}</div>
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full max-w-3xl">{composer}</div>
        </footer>
      </div>
    </div>
  );
}
