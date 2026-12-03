import { headers } from "next/headers";
import { SettingsModalShell } from "../../../../components/admin/settings-modal-shell";
import { sectionFromParams } from "../../../../components/admin/settings-sections";
import { wrongSiteOrigin } from "../../../../lib/server/site-origin";

export const dynamic = "force-dynamic";

export default async function InterceptedSettingsModal({ params }: { params: Promise<{ tab?: string[] }> }) {
  const siteOrigin = wrongSiteOrigin(await headers());
  if (siteOrigin) return null;
  const { tab } = await params;
  return <SettingsModalShell initialSection={sectionFromParams(tab)} isModal />;
}
