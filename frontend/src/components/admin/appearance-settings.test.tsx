import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { readTheme } from "../../lib/theme";
import { AppearanceSettings } from "./appearance-settings";

describe("appearance", () => {
  beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme; });

  it("defaults to light, saves the choice and applies it at once", async () => {
    await act(async () => { render(<AppearanceSettings />); });
    expect((screen.getByLabelText(/Light/) as HTMLInputElement).checked).toBe(true);
    await act(async () => { fireEvent.click(screen.getByLabelText(/Dark/)); });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(readTheme()).toBe("dark");
    await act(async () => { fireEvent.click(screen.getByLabelText(/Light/)); });
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("ignores an unknown stored value", () => {
    localStorage.setItem("gsr.theme", "<script>");
    expect(readTheme()).toBe("light");
  });
});
