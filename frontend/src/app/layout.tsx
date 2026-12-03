import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Good Showroom AI",
  description: "Good Showroom AI local workspace",
};

// The page shrinks when the on-screen keyboard opens, so the composer stays visible.
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content", colorScheme: "light" };

export default function RootLayout({ children, modal }: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return <html lang="en"><body>{children}{modal}</body></html>;
}
