import { headers } from "next/headers";
import { AccessGate } from "../components/access/access-gate";
import { WrongSiteScreen } from "../components/access/access-screens";
import { wrongSiteOrigin } from "../lib/server/site-origin";

export const dynamic = "force-dynamic";

/** NextAuth sends sign-in failures here as `?error=<code>`. Only a short code string passes on. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const siteOrigin = wrongSiteOrigin(await headers());
  if (siteOrigin) return <WrongSiteScreen siteOrigin={siteOrigin} path="/" />;
  const raw = (await searchParams).error;
  const error = typeof raw === "string" && /^[A-Za-z]{1,40}$/.test(raw) ? raw : null;
  return <AccessGate signInError={error} />;
}
