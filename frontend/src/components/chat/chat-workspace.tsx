"use client";

import { useMemo, useState, type ReactNode } from "react";
import { createChatClient, type ChatClient } from "../../lib/chat-client";
import { Composer } from "./composer";
import { SavedChatView } from "./saved-chat-view";
import { useSavedChat } from "./use-saved-chat";
import { WorkspaceShell } from "./workspace-shell";

type Props = {
  scopeLabel: string | null;
  accountLabel?: string;
  headerActions?: ReactNode;
  canChat: boolean;
  onSignOut: () => void;
  onSignedOut: () => void;
  onAccessChanged: () => void;
  client?: ChatClient;
  newId?: () => string;
  /** Milliseconds per revealed word. 0 shows the answer at once. */
  revealDelayMs?: number;
};

function Conversation({ client, newId, canChat, onSignedOut, onAccessChanged, frame, revealDelayMs }: {
  client: ChatClient; newId: () => string; canChat: boolean; revealDelayMs?: number; onSignedOut: () => void; onAccessChanged: () => void;
  frame: (children: ReactNode, composer: ReactNode, centered: boolean) => ReactNode;
}) {
  const controller = useSavedChat({ client, newId, onSignedOut, onAccessChanged });
  const [draft, setDraft] = useState("");
  const centered = controller.turns.length === 0 && !controller.createError;
  const composer = (
    <Composer
      value={draft}
      onValueChange={setDraft}
      busy={controller.busy}
      unavailableReason={!canChat ? "Your role does not include chat." : controller.blockedReason ?? undefined}
      onSubmit={(message) => { void controller.send(message).then((sent) => { if (sent) setDraft(""); }); }}
    />
  );
  return <>{frame(<SavedChatView controller={controller} revealDelayMs={revealDelayMs} />, composer, centered)}</>;
}

/**
 * The signed-in chat page. "New chat" replaces the whole conversation, so its
 * working memory and any late answer for the old chat are dropped.
 */
export function ChatWorkspace({ scopeLabel, accountLabel, headerActions, canChat, onSignOut, onSignedOut, onAccessChanged, client, newId, revealDelayMs }: Props) {
  const chatClient = useMemo(() => client ?? createChatClient(), [client]);
  const makeId = newId ?? (() => crypto.randomUUID());
  const [generation, setGeneration] = useState(0);
  return (
    <Conversation
      key={generation}
      client={chatClient}
      newId={makeId}
      canChat={canChat}
      revealDelayMs={revealDelayMs}
      onSignedOut={onSignedOut}
      onAccessChanged={onAccessChanged}
      frame={(children, composer, centered) => (
        <WorkspaceShell
          mode="saved"
          scopeLabel={scopeLabel}
          accountLabel={accountLabel}
          chats={[]}
          onSelectChat={() => {}}
          onNewChat={() => setGeneration((value) => value + 1)}
          onSignOut={onSignOut}
          headerActions={headerActions}
          composer={composer}
          centered={centered}
        >
          {children}
        </WorkspaceShell>
      )}
    />
  );
}
