import type { Metadata, Viewport } from "next";
import "./globals.css";
import { THEME_BOOT_SCRIPT } from "../lib/theme";

export const metadata: Metadata = {
  title: "Good Showroom AI",
  description: "Good Showroom AI local workspace",
};

// The page shrinks when the on-screen keyboard opens, so the composer stays visible.
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content", colorScheme: "light dark" };

export default function RootLayout({ children, modal }: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  // The boot script sets data-theme before paint, so the html attribute differs from the server render on purpose.
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} /></head>
      <body>{children}{modal}</body>
    </html>
  );
}
