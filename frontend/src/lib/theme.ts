/**
 * Per-browser appearance choice. It is a display preference only, kept in
 * localStorage, and holds no account or business data. Light is the default.
 */
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];
const KEY = "gsr.theme";

export function readTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return THEMES.includes(value as Theme) ? (value as Theme) : "light";
  } catch { return "light"; }
}

function resolved(theme: Theme): "light" | "dark" {
  if (theme !== "system") return theme;
  try { return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch { return "light"; }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = resolved(theme);
}

export function saveTheme(theme: Theme): void {
  try { localStorage.setItem(KEY, theme); } catch { /* Storage may be blocked; the choice lasts for this page only. */ }
  applyTheme(theme);
}

/** Runs before the first paint so a dark page never flashes light. Fixed text, no user input. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${KEY}");if(t==="system"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t==="dark"?"dark":"light"}catch(e){document.documentElement.dataset.theme="light"}})();`;
