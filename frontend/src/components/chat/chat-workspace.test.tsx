import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import sharedFixtures from "../../../../contracts/fixtures.json";
import { apiCall, OUTCOME_UNKNOWN, type ApiError, type CallResult } from "../../lib/api-call";
import { parseApiContract } from "../../lib/api-contracts";
import { followProgress, type ChatClient, type RequestStatus, type SavedChat, type Stage, type TurnData } from "../../lib/chat-client";
import { ChatWorkspace } from "./chat-workspace";

const CHAT = "6aa1704a-7519-4500-8d91-cdaa08572dcb";
const CHAT2 = "7aa1704a-7519-4500-8d91-cdaa08572dcb";
const fixture = (name: string) => JSON.parse(sharedFixtures.cases.find((item) => item.name === name)!.json);
const savedResult: TurnData = fixture("saved_zero_result").data;
const chat = (id = CHAT, version = 0): SavedChat => ({ id, title: "New chat", version, last_activity_at: "2026-11-30T01:00:00Z", mode: "saved" } as SavedChat);
const ok = <T,>(data: T): CallResult<T> => ({ kind: "ok", data });
const err = (code: ApiError["code"], commit_state: ApiError["commit_state"] = null, retryable = false): CallResult<never> => ({ kind: "error", error: { code, message: `${code} message`, retryable, commit_state } });
const answer = (id = CHAT, version = 1): TurnData => ({ ...structuredClone(savedResult), session_id: id, version });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }

function makeClient(overrides: Partial<ChatClient> = {}): ChatClient {
  return {
    followProgress: vi.fn(async () => true),
    createChat: vi.fn(async () => ok(chat())),
    sendTurn: vi.fn(async () => ok(answer())),
    requestStatus: vi.fn(async () => ok<RequestStatus>({ status: "committed", result: answer() })),
    ...overrides,
  };
}

let ids = 0;
const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

async function mount(client = makeClient(), extra: { onSignedOut?: () => void; onAccessChanged?: () => void } = {}) {
  const onSignedOut = extra.onSignedOut ?? vi.fn();
  const onAccessChanged = extra.onAccessChanged ?? vi.fn();
  const view = render(<ChatWorkspace scopeLabel="north" canChat onSignOut={vi.fn()} onSignedOut={onSignedOut} onAccessChanged={onAccessChanged} client={client} newId={newId} revealDelayMs={0} />);
  return { client, onSignedOut, onAccessChanged, view };
}
const box = () => screen.getByLabelText("Your question") as HTMLTextAreaElement;
async function ask(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => { fireEvent.keyDown(box(), { key: "Enter" }); });
}
const click = async (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("saved chat", () => {
  it("creates one chat, sends the expected version, and labels Saved only after a committed result", async () => {
    const pending = deferred<CallResult<TurnData>>();
    const client = makeClient({ sendTurn: vi.fn(() => pending.promise) });
    await mount(client);
    await ask("How many leads?");
    expect(client.createChat).toHaveBeenCalledOnce();
    expect(client.sendTurn).toHaveBeenCalledWith(CHAT, expect.objectContaining({ expected_version: 0, message: "How many leads?" }));
    expect(screen.getAllByRole("status").some((node) => node.textContent === "Preparing your answer.")).toBe(true);
    expect(screen.queryByTestId("save-state")).toBeNull();
    // One active turn: a second question cannot be sent yet.
    fireEvent.change(box(), { target: { value: "Again?" } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => pending.resolve(ok(answer())));
    expect(screen.getByTestId("save-state").textContent).toBe("Saved");
    expect(screen.getAllByText("Total leads: 0.").length).toBeGreaterThan(0);
    await ask("Next question");
    expect(client.createChat).toHaveBeenCalledOnce();
    expect(client.sendTurn).toHaveBeenLastCalledWith(CHAT, expect.objectContaining({ expected_version: 1, message: "Next question" }));
  });

  it("clears the box only after the question is accepted", async () => {
    await mount(makeClient({ createChat: vi.fn(async () => err("persistence_failed")) }));
    await ask("Keep me");
    expect(box().value).toBe("Keep me");
    expect(screen.getByRole("alert").textContent).toContain("Save problem");
  });

  it("checks status after an unknown save instead of running the question again", async () => {
    const client = makeClient({ sendTurn: vi.fn(async () => ({ kind: "error" as const, error: OUTCOME_UNKNOWN })) });
    await mount(client);
    await ask("How many leads?");
    expect(client.requestStatus).toHaveBeenCalledOnce();
    expect(client.sendTurn).toHaveBeenCalledOnce();
    expect(screen.getByTestId("save-state").textContent).toBe("Saved");
  });

  it("shows Still working, then the answer when checked again", async () => {
    const requestStatus = vi.fn()
      .mockResolvedValueOnce(ok<RequestStatus>({ status: "processing", result: null }))
      .mockResolvedValueOnce(ok<RequestStatus>({ status: "committed", result: answer() }));
    await mount(makeClient({ sendTurn: vi.fn(async () => err("request_in_progress", null, true)), requestStatus }));
    await ask("Slow question");
    expect(screen.getByText("Still working")).toBeTruthy();
    expect(screen.getAllByText("Check the status of your last question before you ask another.").length).toBeGreaterThan(0);
    await click("Check again");
    expect(screen.getByTestId("save-state").textContent).toBe("Saved");
  });

  it("offers a retry only after the server confirms the question was not saved, and repeats the identical request", async () => {
    const sendTurn = vi.fn()
      .mockResolvedValueOnce(err("persistence_failed", "unknown"))
      .mockResolvedValueOnce(ok(answer()));
    const client = makeClient({ sendTurn, requestStatus: vi.fn(async () => ok<RequestStatus>({ status: "failed", result: null })) });
    await mount(client);
    await ask("Retry me");
    expect(screen.getByText("Not saved")).toBeTruthy();
    await click("Try again");
    expect(sendTurn).toHaveBeenCalledTimes(2);
    expect(sendTurn.mock.calls[1]).toEqual(sendTurn.mock.calls[0]);
    expect(screen.getByTestId("save-state").textContent).toBe("Saved");
  });

  it("keeps Save status unknown when the check itself fails", async () => {
    await mount(makeClient({ sendTurn: vi.fn(async () => err("deadline_exceeded", "unknown")), requestStatus: vi.fn(async () => err("source_unavailable")) }));
    await ask("Lost");
    expect(screen.getByText("Save status unknown")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("blocks a stale chat after a version conflict until a new chat starts", async () => {
    await mount(makeClient({ sendTurn: vi.fn(async () => err("version_conflict")) }));
    await ask("Conflict");
    expect(box().disabled).toBe(true);
    expect(screen.getAllByText("This chat changed somewhere else. Start a new chat to continue.").length).toBeGreaterThan(0);
    await click("New chat");
    expect(box().disabled).toBe(false);
    expect(screen.queryByText("Conflict")).toBeNull();
  });

  it("drops a late answer after New chat", async () => {
    const pending = deferred<CallResult<TurnData>>();
    const client = makeClient({ sendTurn: vi.fn(() => pending.promise), createChat: vi.fn().mockResolvedValueOnce(ok(chat(CHAT))).mockResolvedValueOnce(ok(chat(CHAT2))) });
    await mount(client);
    await ask("Old chat question");
    await click("New chat");
    await act(async () => pending.resolve(ok(answer(CHAT))));
    expect(screen.queryByText("Total leads: 0.")).toBeNull();
    expect(screen.queryByText("Old chat question")).toBeNull();
  });

  it("returns to sign-in on session loss and ignores the late reply after unmount", async () => {
    const pending = deferred<CallResult<TurnData>>();
    const onSignedOut = vi.fn();
    const { view } = await mount(makeClient({ sendTurn: vi.fn(() => pending.promise) }), { onSignedOut });
    await ask("Question");
    view.unmount();
    await act(async () => pending.resolve({ kind: "signed_out" }));
    expect(onSignedOut).not.toHaveBeenCalled();
    await mount(makeClient({ sendTurn: vi.fn(async () => ({ kind: "signed_out" as const })) }), { onSignedOut });
    await ask("Question");
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  it("asks the page to recheck access on a refusal", async () => {
    const onAccessChanged = vi.fn();
    await mount(makeClient({ sendTurn: vi.fn(async () => err("policy_changed")) }), { onAccessChanged });
    await ask("Question");
    expect(onAccessChanged).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert").textContent).toContain("Permissions changed");
  });

  it("shows an unconfirmed answer as Not saved and never as Saved", async () => {
    await mount(makeClient({ sendTurn: vi.fn(async () => ok({ ...answer(), mode: "saved" as const, persistence: "not_saved" as const })) }));
    await ask("Question");
    expect(screen.getByTestId("save-state").textContent).toBe("Not saved");
  });

  it("writes nothing to browser storage", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    await mount();
    await ask("Private question");
    expect(stored).not.toHaveBeenCalled();
  });
});

describe("chat transport", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const csrf = () => json({ schema_version: 1, request_id: "8a7f6c1e-1d2b-4c3d-9e8f-0a1b2c3d4e5f", data: { csrf_token: "abcdefghijklmnopqrstuvwxyz012345" } });

  it("reports an unknown outcome when a sent write loses its connection", async () => {
    const fetchImpl = (async (path: string) => { if (path === "/api/v1/csrf") return csrf(); throw new TypeError("network"); }) as typeof fetch;
    const result = await apiCall(fetchImpl, "POST", "/api/v1/saved-chats", "SavedChatEnvelope", { request_id: CHAT }, "CreateChatRequest");
    expect(result).toEqual({ kind: "error", error: OUTCOME_UNKNOWN });
  });

  it("reports unavailable, not unknown, when a write never left the browser", async () => {
    const fetchImpl = (async () => { throw new TypeError("network"); }) as typeof fetch;
    const result = await apiCall(fetchImpl, "POST", "/api/v1/saved-chats", "SavedChatEnvelope", { request_id: CHAT }, "CreateChatRequest");
    expect(result.kind === "error" && result.error.commit_state).toBe(null);
  });

  it("rejects a status reply that mixes committed state and result", () => {
    const envelope = (data: unknown) => JSON.stringify({ schema_version: 1, request_id: CHAT, data });
    expect(() => parseApiContract("SavedRequestEnvelope", envelope({ status: "committed", result: null }), 200)).toThrow();
    expect(() => parseApiContract("SavedRequestEnvelope", envelope({ status: "failed", result: answer() }), 200)).toThrow();
    expect(parseApiContract("SavedRequestEnvelope", envelope({ status: "committed", result: answer() }), 200).data.status).toBe("committed");
    expect(parseApiContract("SavedRequestEnvelope", envelope({ status: "processing", result: null }), 200).data.result).toBeNull();
  });
});

describe("progress (TICKET-059)", () => {
  it("shows server stages while the turn runs, then only the checked answer", async () => {
    const pending = deferred<CallResult<TurnData>>();
    let push!: (stage: Stage) => void;
    let signal!: AbortSignal;
    const client = makeClient({
      sendTurn: vi.fn(() => pending.promise),
      followProgress: vi.fn(async (_chat: string, _request: string, onStage: (stage: Stage) => void, abort: AbortSignal) => { push = onStage; signal = abort; return true; }),
    });
    await mount(client);
    await ask("How many leads?");
    expect(client.followProgress).toHaveBeenCalledWith(CHAT, expect.any(String), expect.any(Function), expect.any(AbortSignal));
    expect(screen.getAllByRole("status").some((node) => node.textContent === "Preparing your answer.")).toBe(true);
    await act(async () => push("checking_access"));
    expect(screen.getByText("Checking your access.")).toBeTruthy();
    await act(async () => push("reading_data"));
    expect(screen.getByText("Reading your permitted data.")).toBeTruthy();
    expect(screen.getByText("Question received: done")).toBeTruthy();
    expect(screen.queryByText("Total leads: 0.")).toBeNull();
    await act(async () => pending.resolve(ok(answer())));
    expect(signal.aborted).toBe(true);
    expect(screen.queryByText(/Reading your permitted data/)).toBeNull();
    expect(screen.getByTestId("save-state").textContent).toBe("Saved");
  });

  it("returns to the fallback text when the stream breaks mid-turn", async () => {
    const pending = deferred<CallResult<TurnData>>();
    const stream = deferred<boolean>();
    const client = makeClient({
      sendTurn: vi.fn(() => pending.promise),
      followProgress: vi.fn(async (_chat: string, _request: string, onStage: (stage: Stage) => void) => { onStage("reading_data"); return stream.promise; }),
    });
    await mount(client);
    await ask("How many leads?");
    expect(screen.getByText("Reading your permitted data.")).toBeTruthy();
    await act(async () => stream.resolve(false));
    expect(screen.queryByText("Reading your permitted data.")).toBeNull();
    expect(screen.getAllByRole("status").some((node) => node.textContent === "Preparing your answer.")).toBe(true);
    await act(async () => pending.resolve(ok(answer())));
  });

  it("parses only known stages, moves forward only and stops at end", async () => {
    const LF = String.fromCharCode(10);
    const block = (name: string, data: string) => `event: ${name}${LF}data: ${data}${LF}${LF}`;
    const body = [
      block("stage", '{"stage":"received"}'), block("stage", '{"stage":"reading_data"}'),
      block("stage", '{"stage":"checking_access"}'), block("stage", '{"stage":"Total 42"}'),
      block("stage", '{"stage":"saving"}'), block("end", "{}"), block("stage", '{"stage":"saving"}'),
    ].join("");
    const fetchImpl = (async () => new Response(body, { headers: { "content-type": "text/event-stream" } })) as typeof fetch;
    const seen: Stage[] = [];
    await followProgress(fetchImpl, CHAT, CHAT2, (stage) => seen.push(stage), new AbortController().signal);
    expect(seen).toEqual(["received", "reading_data", "saving"]);
    const cut = (async () => new Response(block("stage", '{"stage":"received"}'), { headers: { "content-type": "text/event-stream" } })) as typeof fetch;
    await expect(followProgress(cut, CHAT, CHAT2, () => {}, new AbortController().signal)).resolves.toBe(false);
    const failing = (async () => { throw new Error("down"); }) as typeof fetch;
    await expect(followProgress(failing, CHAT, CHAT2, () => {}, new AbortController().signal)).resolves.toBe(false);
    const json = (async () => Response.json({})) as typeof fetch;
    await followProgress(json, CHAT, "bad", (stage) => seen.push(stage), new AbortController().signal);
    expect(seen).toHaveLength(3);
  });
});
