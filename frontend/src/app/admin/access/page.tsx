import type { Metadata } from "next";
import { headers } from "next/headers";
import { WrongSiteScreen } from "../../../components/access/access-screens";
import { AdminGate } from "../../../components/admin/admin-gate";
import { wrongSiteOrigin } from "../../../lib/server/site-origin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Access settings - Good Showroom AI" };

export default async function AccessSettingsPage() {
  const siteOrigin = wrongSiteOrigin(await headers());
  if (siteOrigin) return <WrongSiteScreen siteOrigin={siteOrigin} path="/admin/access" />;
  return <AdminGate />;
}
