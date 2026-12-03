import type { Metadata } from "next";
import { headers } from "next/headers";
import { WrongSiteScreen } from "../../../components/access/access-screens";
import { SettingsModalShell } from "../../../components/admin/settings-modal-shell";
import { sectionFromParams } from "../../../components/admin/settings-sections";
import { wrongSiteOrigin } from "../../../lib/server/site-origin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings - Good Showroom AI" };

export default async function SettingsPage({ params }: { params: Promise<{ tab?: string[] }> }) {
  const siteOrigin = wrongSiteOrigin(await headers());
  if (siteOrigin) return <WrongSiteScreen siteOrigin={siteOrigin} path="/settings" />;
  const { tab } = await params;
  return <SettingsModalShell initialSection={sectionFromParams(tab)} isModal={false} />;
}
