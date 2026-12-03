export type SettingsSection = "roles" | "people" | "requests" | "preapprovals" | "staff" | "app";

export function sectionFromParams(tab?: string[]): SettingsSection {
  const raw = tab?.[0];
  if (raw === "roles" || raw === "people" || raw === "requests" || raw === "preapprovals" || raw === "staff" || raw === "app") {
    return raw;
  }
  return "roles";
}
