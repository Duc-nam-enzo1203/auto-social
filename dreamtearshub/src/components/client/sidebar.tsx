"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import {
  Bell,
  BookOpenText,
  ChartNoAxesColumn,
  Columns3,
  Gift,
  KeyRound,
  LayoutGrid,
  LogOut,
  Megaphone,
  Menu,
  Package,
  PackageX,
  Printer,
  ReceiptText,
  Settings,
  Sparkles,
  Star,
  Trophy,
  UserCog,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type Item = { href: string; label: string; icon: LucideIcon; exact?: boolean; badge?: number };

function NavPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={clsx("nav-progress", pending && "is-pending")} />;
}
type Group = { label: string; items: Item[] };

export function Sidebar({
  appName,
  user,
  unread,
  logout,
}: {
  appName: string;
  user: { name: string; username: string; role: "ADMIN" | "MARKETING" };
  unread: number;
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    setOpen(false);
    setPendingHref(null);
  }

  const groups: Group[] = [
    { label: "", items: [{ href: "/", label: "Tổng quan", icon: LayoutGrid, exact: true }] },
    {
      label: "KOC",
      items: [
        { href: "/koc", label: "Danh sách KOC", icon: Sparkles, exact: true },
        { href: "/koc/campaigns", label: "Chiến dịch KOC", icon: Megaphone },
        { href: "/koc/compare", label: "So sánh KOC", icon: Columns3 },
        { href: "/koc/settings", label: "Phân loại & ưu đãi", icon: Gift },
      ],
    },
    {
      label: "Đơn hàng",
      items: [
        { href: "/orders", label: "Tổng quan đơn", icon: ChartNoAxesColumn, exact: true },
        { href: "/orders/external", label: "Đơn ngoài", icon: ReceiptText },
        { href: "/orders/issues", label: "Khiếu nại & tráo", icon: PackageX },
        { href: "/orders/reviews", label: "Báo cáo 1–2 sao", icon: Star },
        { href: "/orders/fake-bill", label: "Fake Bill", icon: Printer },
      ],
    },
    {
      label: "Sản phẩm",
      items: [{ href: "/products", label: "Danh sách sản phẩm", icon: Package }],
    },
    {
      label: "Khách hàng",
      items: [
        { href: "/customers", label: "Danh sách khách", icon: Users, exact: true },
        { href: "/customers/campaigns", label: "Chiến dịch khách", icon: Trophy },
        { href: "/customers/settings", label: "Ưu đãi & nhắc lịch", icon: Gift },
      ],
    },
    {
      label: "Hệ thống",
      items: [
        { href: "/notifications", label: "Thông báo", icon: Bell, badge: unread },
        ...(user.role === "ADMIN"
          ? [
              { href: "/ai-knowledge", label: "Tài liệu & Rules AI", icon: BookOpenText },
              { href: "/users", label: "Tài khoản & phân quyền", icon: UserCog },
              { href: "/settings", label: "Cài đặt app", icon: Settings },
            ]
          : []),
        { href: "/account", label: "Đổi mật khẩu", icon: KeyRound },
      ],
    },
  ];

  const isActive = (item: Item) =>
    pendingHref
      ? item.href === pendingHref
      : item.exact
        ? pathname === item.href
        : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-hairline-soft bg-canvas/95 px-4 backdrop-blur lg:hidden">
        <Link href="/" className="text-base font-[650]">
          {appName}
        </Link>
        <div className="flex items-center gap-1">
          <Link href="/notifications" className="relative inline-flex size-10 items-center justify-center rounded-full hover:bg-canvas-soft" aria-label="Thông báo">
            <Bell className="size-5" />
            {unread > 0 ? <span className="absolute top-2 right-2 size-2 rounded-full bg-accent" /> : null}
          </Link>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full hover:bg-canvas-soft"
            onClick={() => setOpen(true)}
            aria-label="Mở menu"
          >
            <Menu className="size-5" />
          </button>
        </div>
      </div>

      {open ? <div className="fixed inset-0 z-40 bg-ink/30 lg:hidden" onClick={() => setOpen(false)} aria-hidden /> : null}

      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-hairline-soft bg-canvas transition-transform duration-300 ease-out-expo",
          "lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[72px] shrink-0 items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="squircle inline-flex size-8 items-center justify-center bg-ink text-[13px] font-[650] text-white">
              {appName.slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate text-base font-[650]">{appName}</span>
          </Link>
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-full hover:bg-canvas-soft lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Đóng menu"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Điều hướng chính">
          {groups.map((group) => (
            <div key={group.label || "root"} className="mb-3">
              {group.label ? <p className="px-3 pt-3 pb-1.5 text-xs font-semibold text-faint">{group.label}</p> : null}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0 && item.href !== pathname) setPendingHref(item.href);
                        }}
                        aria-current={active ? "page" : undefined}
                        className={clsx(
                          "flex h-10 items-center gap-3 rounded-full px-3 text-[13.5px] font-semibold transition-colors",
                          active ? "bg-ink text-white" : "text-ink-soft hover:bg-canvas-soft",
                        )}
                      >
                        <Icon className={clsx("size-[18px] shrink-0", active ? "text-white" : "text-muted")} strokeWidth={1.8} />
                        <span className="flex-1 truncate">{item.label}</span>
                        <NavPending />
                        {item.badge ? (
                          <span
                            className={clsx(
                              "num inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
                              active ? "bg-white text-ink" : "bg-accent text-white",
                            )}
                          >
                            {item.badge > 99 ? "99+" : item.badge}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-hairline-soft p-3">
          <div className="flex items-center gap-3 rounded-full bg-canvas-soft py-1.5 pr-1.5 pl-1.5">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-semibold">{user.name}</p>
              <p className="truncate text-xs text-muted">{user.role === "ADMIN" ? "Admin" : "Marketing"}</p>
            </div>
            <form action={logout}>
              <button
                type="submit"
                className="inline-flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink"
                aria-label="Đăng xuất"
                title="Đăng xuất"
              >
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}