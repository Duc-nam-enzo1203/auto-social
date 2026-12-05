import type { Metadata } from "next";
import clsx from "clsx";
import { Cake, CalendarHeart, Check, Circle, Tag, Trophy } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { param } from "@/lib/queries";
import { EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { SectionTabs } from "@/components/client/section-tabs";
import { clearRead, markAllRead, openNotification, toggleRead } from "./actions";
import { ScanButton } from "./scan-button";

export const metadata: Metadata = { title: "Thông báo" };

const icons: Record<string, typeof Cake> = { BIRTHDAY: Cake, HOLIDAY: CalendarHeart, SALE: Tag, CAMPAIGN: Trophy };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const user = await requireUser();
  const sp = await searchParams;
  const onlyUnread = param(sp, "view") !== "all";

  const [notifications, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId: user.id, ...(onlyUnread ? { read: false } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  return (
    <>
      <PageHeader
        title="Thông báo."
        description="Sinh nhật, ngày lễ, ngày sale sắp tới và khách đạt chiến dịch. App tự quét mỗi ngày một lần; email được gửi kèm nếu đã cấu hình SMTP và tài khoản có email."
        actions={
          <>
            <ScanButton />
            {unread > 0 ? (
              <form action={markAllRead}>
                <button type="submit" className={buttonClass("primary")}><Check /> Đánh dấu đã đọc hết</button>
              </form>
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTabs
            tabs={[
              { href: "/notifications", label: `Chưa đọc (${unread})`, active: onlyUnread },
              { href: "/notifications?view=all", label: "Tất cả", active: !onlyUnread },
            ]}
          />
          {!onlyUnread ? (
            <form action={clearRead}>
              <button type="submit" className={buttonClass("ghost", "sm")}>Xóa thông báo đã đọc</button>
            </form>
          ) : null}
        </div>
      </PageHeader>

      {notifications.length === 0 ? (
        <EmptyState title={onlyUnread ? "Bạn đã đọc hết thông báo." : "Chưa có thông báo nào."}>
          Nhắc việc mới sẽ xuất hiện ở đây trước ngày diễn ra theo số ngày bạn đặt trong phần ưu đãi.
        </EmptyState>
      ) : (
        <ul className="flex flex-col">
          {notifications.map((n) => {
            const Icon = icons[n.kind] ?? Circle;
            return (
              <li key={n.id} className="flex items-start gap-4 border-t border-hairline-soft py-4 first:border-t-0">
                <span
                  className={clsx(
                    "squircle mt-0.5 inline-flex size-10 shrink-0 items-center justify-center",
                    n.kind === "CAMPAIGN" || n.kind === "BIRTHDAY" ? "bg-accent-soft text-accent" : "bg-canvas-soft text-ink",
                  )}
                >
                  <Icon className="size-[18px]" aria-hidden />
                </span>
                <form action={openNotification.bind(null, n.id)} className="min-w-0 flex-1">
                  <button type="submit" className="block w-full text-left">
                    <span className={clsx("block", n.read ? "text-muted" : "font-semibold")}>{n.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{n.body}</span>
                    <span className="num mt-1 block text-xs text-faint">
                      {formatDateTime(n.createdAt)}
                      {n.emailedAt ? " · đã gửi email" : ""}
                    </span>
                  </button>
                </form>
                <form action={toggleRead.bind(null, n.id)}>
                  <button
                    type="submit"
                    title={n.read ? "Đánh dấu chưa đọc" : "Đánh dấu đã đọc"}
                    aria-label={n.read ? "Đánh dấu chưa đọc" : "Đánh dấu đã đọc"}
                    className={buttonClass("ghost", "sm", "size-9 px-0")}
                  >
                    {n.read ? <Circle /> : <span className="size-2.5 rounded-full bg-accent" />}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
