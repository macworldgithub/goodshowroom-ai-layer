export type SettingsSection = "roles" | "people" | "requests" | "preapprovals" | "staff" | "app" | "appearance";

export function sectionFromParams(tab?: string[]): SettingsSection {
  const raw = tab?.[0];
  if (raw === "roles" || raw === "people" || raw === "requests" || raw === "preapprovals" || raw === "staff" || raw === "app" || raw === "appearance") {
    return raw;
  }
  return "roles";
}
