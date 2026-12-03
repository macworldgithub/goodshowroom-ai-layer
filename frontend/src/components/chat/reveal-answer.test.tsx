import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import sharedFixtures from "../../../../contracts/fixtures.json";
import type { TurnData } from "../../lib/chat-client";
import { RevealAnswer, revealSteps } from "./reveal-answer";

const base: TurnData = JSON.parse(sharedFixtures.cases.find((item) => item.name === "saved_zero_result")!.json).data;
function withValue(value: number): TurnData {
  const copy = structuredClone(base);
  copy.response.answer = `Total leads: ${value}.`;
  copy.response.claims[0].text = copy.response.answer;
  copy.response.facts[0].value = value;
  copy.response.datasets[0].rows[0].value = value;
  return copy;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("revealSteps", () => {
  it("keeps whole words, so numbers are never partial", () => {
    expect(revealSteps("Total leads: 1,234.")).toEqual(["Total ", "leads: ", "1,234."]);
    expect(revealSteps("")).toEqual([]);
  });
});

describe("RevealAnswer", () => {
  it("reveals words over time, gives screen readers the full text, then shows the full answer", () => {
    vi.useFakeTimers();
    render(<RevealAnswer result={withValue(1234)} delayMs={30} />);
    const revealing = screen.getByTestId("revealing");
    expect(revealing.getAttribute("aria-hidden")).toBe("true");
    expect(revealing.textContent).toBe("");
    expect(screen.getByText("Total leads: 1234.").className).toContain("sr-only");
    act(() => { vi.advanceTimersByTime(30); });
    expect(screen.getByTestId("revealing").textContent).toBe("Total ");
    act(() => { vi.advanceTimersByTime(30); });
    // Each step is a whole word. The number never shows as "1" or "12".
    expect(screen.getByTestId("revealing").textContent).toBe("Total leads: ");
    act(() => { vi.advanceTimersByTime(30); });
    expect(screen.queryByTestId("revealing")).toBeNull();
    expect(screen.getAllByText("Total leads: 1234.").length).toBeGreaterThan(0);
  });

  it("shows the answer at once with no delay or with reduced motion", () => {
    render(<RevealAnswer result={withValue(5)} delayMs={0} />);
    expect(screen.queryByTestId("revealing")).toBeNull();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    render(<RevealAnswer result={withValue(6)} delayMs={30} />);
    expect(screen.queryByTestId("revealing")).toBeNull();
  });
});
