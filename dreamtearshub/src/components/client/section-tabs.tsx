"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

export function SectionTabs({ tabs }: { tabs: { href: string; label: string; exact?: boolean; active?: boolean }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Mục con" className="inline-flex max-w-full overflow-x-auto rounded-full bg-canvas-soft p-1">
      {tabs.map((tab) => {
        const active =
          tab.active ?? (tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition-colors",
              active ? "bg-canvas text-ink shadow-[0_1px_3px_rgb(20_20_20/0.1)]" : "text-muted hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
