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
        className="min-h-[44px] rounded-lg border border-blue-700 px-4 text-sm font-semibold text-blue-800 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        New chat
      </button>
      <nav aria-label="Saved chats" className="min-h-0 flex-1 overflow-y-auto">
        {chats.length === 0 ? (
          <p className="px-1 text-sm text-slate-600">No saved chats yet.</p>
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
                      "flex min-h-[44px] w-full flex-col items-start justify-center rounded-lg px-3 py-1 text-left hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700",
                      active && "bg-blue-50 ring-1 ring-blue-700",
                    )}
                  >
                    <span className="w-full truncate text-sm font-medium text-slate-900">{chat.title}</span>
                    <span className="text-xs text-slate-600">{chat.updatedLabel}</span>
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
