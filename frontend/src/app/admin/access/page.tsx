import type { Metadata } from "next";
import { AdminGate } from "../../../components/admin/admin-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Access settings - Good Showroom AI" };

export default function AccessSettingsPage() {
  return <AdminGate />;
}
