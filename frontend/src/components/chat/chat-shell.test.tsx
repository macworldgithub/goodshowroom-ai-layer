import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { MAX_MESSAGE_CHARACTERS, hasMessageText, messageLength } from "../../lib/message-limits";
import { Composer } from "./composer";
import { WorkspaceShell } from "./workspace-shell";

type HarnessProps = { onSubmit?: (message: string) => void; busy?: boolean; start?: string; unavailableReason?: string };

/** A parent that owns the text, like the real chat page will. */
function Harness({ onSubmit = vi.fn(), busy = false, start = "", unavailableReason }: HarnessProps) {
  const [value, setValue] = useState(start);
  return <Composer value={value} onValueChange={setValue} onSubmit={onSubmit} busy={busy} unavailableReason={unavailableReason} />;
}
const box = () => screen.getByLabelText("Your question") as HTMLTextAreaElement;
const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const ideographicSpace = String.fromCodePoint(0x3000);
const noBreakSpace = String.fromCodePoint(0xa0);
const lineSeparator = String.fromCodePoint(0x2028);
const zeroWidthSpace = String.fromCodePoint(0x200b);
const emoji = String.fromCodePoint(0x1f600);

describe("message limits", () => {
  it("counts Unicode characters like the API and treats Python whitespace as blank", () => {
    expect(messageLength(`a${emoji}b`)).toBe(3);
    expect(messageLength(emoji.repeat(4000))).toBe(4000);
    expect(hasMessageText(` \t\n${noBreakSpace}${ideographicSpace}${lineSeparator}`)).toBe(false);
    expect(hasMessageText("")).toBe(false);
    expect(hasMessageText(" a ")).toBe(true);
    expect(hasMessageText(zeroWidthSpace)).toBe(true); // not Python whitespace
  });
});

describe("Composer", () => {
  it("sends the exact text on Enter and not on Shift+Enter", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} start="  How many leads?  " />);
    expect(fireEvent.keyDown(box(), { key: "Enter", shiftKey: true })).toBe(true); // not cancelled, so a new line is added
    expect(onSubmit).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(box(), { key: "Enter" })).toBe(false); // cancelled: no new line
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("  How many leads?  ");
  });

  it("does not send while an input method is composing", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} start="composing" />);
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("ignores modified Enter keys", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} start="hello" />);
    for (const modifier of ["ctrlKey", "altKey", "metaKey"]) fireEvent.keyDown(box(), { key: "Enter", [modifier]: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("blocks empty and whitespace-only messages", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    expect(send().disabled).toBe(true);
    type(` \n\t${noBreakSpace} `);
    expect(send().disabled).toBe(true);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    type("ok");
    expect(send().disabled).toBe(false);
  });

  it("allows exactly 4,000 characters, counts emoji once and blocks 4,001", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    type(emoji.repeat(MAX_MESSAGE_CHARACTERS)); // 8,000 UTF-16 units but 4,000 characters
    expect(send().disabled).toBe(false);
    expect(screen.getByText(/4,000 \/ 4,000/)).toBeTruthy();
    type("a".repeat(MAX_MESSAGE_CHARACTERS + 1));
    expect(send().disabled).toBe(true);
    expect(box().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/Too long\. Remove 1\./)).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box().value.length).toBe(MAX_MESSAGE_CHARACTERS + 1); // pasted text is never cut silently
  });

  it("blocks a duplicate submission while the parent says busy, and keeps the text", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} busy start="hello" />);
    expect(send().disabled).toBe(true);
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.submit(box().closest("form")!);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box().value).toBe("hello");
    // The conversation view owns the only progress status; the composer adds none.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("disables the box and explains why when unavailable", () => {
    render(<Harness start="hello" unavailableReason="Chat is not connected yet." />);
    expect(box().disabled).toBe(true);
    expect(send().disabled).toBe(true);
    expect(screen.getByText("Chat is not connected yet.")).toBeTruthy();
  });

  it("submits through the Send button", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} start="hi" />);
    fireEvent.click(send());
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("hi");
  });
});

const chats = [
  { id: "c1", title: "Leads last week", updatedLabel: "Today" },
  { id: "c2", title: "<img src=x onerror=alert(1)>", updatedLabel: "Yesterday" },
];

function Shell(props: Partial<ComponentProps<typeof WorkspaceShell>> = {}) {
  return (
    <WorkspaceShell mode="saved" scopeLabel="Site A" chats={chats} activeChatId="c1" onSelectChat={() => {}} onNewChat={() => {}} composer={<Harness />} {...props}>
      <p>Conversation area</p>
    </WorkspaceShell>
  );
}

describe("WorkspaceShell", () => {
  it("shows mode, scope, notice, conversation and composer", () => {
    render(<Shell />);
    expect(screen.getByTestId("mode-label").textContent).toBe("Saved chat");
    expect(screen.getByTestId("scope-label").textContent).toBe("Scope: Site A");
    expect(screen.getByTestId("mode-notice").textContent).toBe("Saved chats can be reviewed by administrators.");
    expect(within(screen.getByRole("main", { name: "Conversation" })).getByText("Conversation area")).toBeTruthy();
    expect(screen.getByLabelText("Your question")).toBeTruthy();
  });

  it("states the temporary privacy text and a missing scope", () => {
    render(<Shell mode="temporary" scopeLabel={null} />);
    expect(screen.getByTestId("mode-label").textContent).toBe("Temporary chat");
    expect(screen.getByTestId("mode-notice").textContent).toBe("This chat is not saved in your history and cannot be reviewed later by an administrator. Your usual data permissions still apply.");
    expect(screen.getByTestId("scope-label").textContent).toBe("No scope selected");
  });

  it("marks the active chat, selects chats and starts a new chat", () => {
    const onSelectChat = vi.fn();
    const onNewChat = vi.fn();
    render(<Shell onSelectChat={onSelectChat} onNewChat={onNewChat} />);
    const nav = within(screen.getByRole("navigation", { name: "Saved chats" }));
    expect(nav.getByRole("button", { name: /Leads last week/ }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(nav.getByRole("button", { name: /onerror/ }));
    expect(onSelectChat).toHaveBeenCalledExactlyOnceWith("c2");
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(onNewChat).toHaveBeenCalledOnce();
  });

  it("shows hostile titles as plain text", () => {
    const { container } = render(<Shell />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("shows an empty-list message", () => {
    render(<Shell chats={[]} />);
    expect(screen.getByText("No saved chats yet.")).toBeTruthy();
  });

  it("opens the mobile menu with focus inside, traps Tab, closes on Escape and returns focus", () => {
    render(<Shell />);
    const opener = screen.getByRole("button", { name: "Menu" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Chat menu" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const close = within(dialog).getByRole("button", { name: "Close menu" });
    expect(document.activeElement).toBe(close);
    const last = within(dialog).getAllByRole("button").at(-1)!;
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes the mobile menu after a chat is chosen", () => {
    const onSelectChat = vi.fn();
    render(<Shell onSelectChat={onSelectChat} />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Leads last week/ }));
    expect(onSelectChat).toHaveBeenCalledWith("c1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows sign out only when a handler is given", () => {
    const onSignOut = vi.fn();
    const { rerender } = render(<Shell />);
    expect(screen.queryByRole("button", { name: /Account menu/ })).toBeNull();
    rerender(<Shell onSignOut={onSignOut} accountLabel="person@example.test" />);
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    expect(screen.getAllByText("person@example.test").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("writes nothing to browser storage", () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    render(<Shell />);
    type("some private question");
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(stored).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
  });
});
