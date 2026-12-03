"use client";

import { useEffect, useState } from "react";
import { applyTheme, readTheme, saveTheme, type Theme } from "../../lib/theme";

const OPTIONS: Array<[Theme, string, string]> = [
  ["light", "Light", "Always use the light theme."],
  ["dark", "Dark", "Always use the dark theme."],
  ["system", "System", "Follow your device setting."],
];

/** Appearance choice for this browser. Saved on this device only. */
export function AppearanceSettings() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const current = readTheme();
    void Promise.resolve().then(() => setTheme(current));
    if (current !== "system") return;
    // Follow a device change while "System" is chosen.
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [theme]);

  return (
    <section aria-label="Appearance" className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-[var(--gsr-text)]">Appearance</h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-[var(--gsr-muted)]">Theme. Saved on this device only.</legend>
        {OPTIONS.map(([value, label, help]) => (
          <label key={value} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-[var(--gsr-border)] px-3 py-2 hover:bg-[var(--gsr-selected)]">
            <input type="radio" name="theme" value={value} className="h-4 w-4 accent-[var(--gsr-accent)]" checked={theme === value}
              onChange={() => { saveTheme(value); setTheme(value); }} />
            <span className="flex flex-col">
              <span className="text-sm font-medium text-[var(--gsr-text)]">{label}</span>
              <span className="text-xs text-[var(--gsr-muted)]">{help}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}
