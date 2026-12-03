"use client";

import { cn } from "../../lib/utils";

export type SavedChatItem = { id: string; title: string; updatedLabel: string };

export type SavedChatListProps = {
  chats: readonly SavedChatItem[];
  activeId?: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  /** Called after the user picks a chat or New chat. The mobile sheet uses it to close. */
  onNavigate?: () => void;
};

/** Saved-chat navigation. Titles are plain text and are cut short by layout, never changed. */
export function SavedChatList({ chats, activeId = null, onSelect, onNewChat, onNavigate }: SavedChatListProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <button
        type="button"
        onClick={() => { onNewChat(); onNavigate?.(); }}
        className="flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--gsr-border)] bg-white px-3 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]"
      >
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--gsr-accent)] text-xs font-bold text-white">+</span>
        New chat
      </button>
      <nav aria-label="Saved chats" className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-1 px-2 text-xs font-medium text-[var(--gsr-muted)]">Recents</p>
        {chats.length === 0 ? (
          <p className="px-2 text-sm text-[var(--gsr-muted)]">No saved chats yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {chats.map((chat) => {
              const active = chat.id === activeId;
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => { onSelect(chat.id); onNavigate?.(); }}
                    className={cn(
                      "flex min-h-[44px] w-full flex-col items-start justify-center rounded-lg px-3 py-1 text-left hover:bg-[var(--gsr-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)]",
                      active && "bg-[var(--gsr-selected)] ring-1 ring-[var(--gsr-accent)]",
                    )}
                  >
                    <span className="w-full truncate text-sm font-medium text-[var(--gsr-text)]">{chat.title}</span>
                    <span className="text-xs text-[var(--gsr-muted)]">{chat.updatedLabel}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </div>
  );
}
