import { AccessGate } from "../components/access/access-gate";

export const dynamic = "force-dynamic";

/** NextAuth sends sign-in failures here as `?error=<code>`. Only a short code string passes on. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).error;
  const error = typeof raw === "string" && /^[A-Za-z]{1,40}$/.test(raw) ? raw : null;
  return <AccessGate signInError={error} />;
}
