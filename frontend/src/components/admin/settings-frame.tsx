"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export type SettingsNavItem = {
  id: string;
  label: string;
  active: boolean;
  onSelect: () => void;
};

type Props = {
  title: string;
  navLabel: string;
  items: readonly SettingsNavItem[];
  otherLink?: { href: string; label: string };
  children: ReactNode;
};

const navItemClass = (active: boolean) =>
  `flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D] ${
    active
      ? "bg-[#ECFCCB] font-semibold text-[#3F6212]"
      : "font-medium text-[#18181B] hover:bg-[#ECFCCB]/70 hover:text-[#3F6212]"
  }`;

/**
 * Shared Claude-style Settings shell for admin pages: top header with Back to chat,
 * a left section rail on #F1F3F2, and a #FAFAFA content pane separated by #E2E5E3 borders.
 */
export function SettingsFrame({ title, navLabel, items, otherLink, children }: Props) {
  return (
    <main className="min-h-dvh bg-[#FAFAFA] px-4 py-6 text-[#18181B] sm:py-10">
      <div className="mx-auto flex w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#E2E5E3] bg-[#FAFAFA] shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E5E3] px-6 py-4">
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B]">{title}</h1>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E5E3] px-3.5 text-sm font-medium text-[#18181B] hover:bg-[#ECFCCB] hover:text-[#3F6212] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D]"
          >
            Back to chat
          </Link>
        </header>

        <div className="flex min-h-[32rem] flex-col md:flex-row">
          <aside className="flex w-full shrink-0 flex-col justify-between gap-3 border-b border-[#E2E5E3] bg-[#F1F3F2] p-3 md:w-60 md:border-r md:border-b-0">
            <div role="tablist" aria-label={navLabel} className="flex flex-wrap gap-1 md:flex-col">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={item.active}
                  className={navItemClass(item.active)}
                  onClick={item.onSelect}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {otherLink ? (
              <div className="border-t border-[#E2E5E3] pt-2">
                <Link
                  href={otherLink.href}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-sm font-medium text-[#52525B] hover:bg-[#ECFCCB] hover:text-[#3F6212] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65A30D]"
                >
                  <span>{otherLink.label}</span>
                  <span aria-hidden="true">↗</span>
                </Link>
              </div>
            ) : null}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-4 bg-[#FAFAFA] p-6">
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
