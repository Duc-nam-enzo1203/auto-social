import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, ownerScope, requireUser } from "@/lib/auth";
import { addDays, addMonths, formatDayMonth, formatNumber, formatVnd, percentChange, startOfDay, startOfMonth } from "@/lib/format";
import { REVENUE_WHERE, issueStatus, issueType, orderStatus, tierOf } from "@/lib/labels";
import { getUpcoming } from "@/lib/occasions";
import { kocSubtitle } from "@/lib/platforms";
import { Badge, ButtonLink, Card, KocAvatar, LabelBadge, SectionTitle, Stat, StatStrip, Table, Td, Th } from "@/components/ui";
import { RevenueChart } from "@/components/client/charts";
import { UpcomingList } from "@/components/upcoming";

export const metadata: Metadata = { title: "Tổng quan" };

export default async function DashboardPage() {
  const user = await requireUser();
  const scope = ownerScope(user);
  const now = new Date();
  const monthStart = startOfMonth(now);
  const prevMonthStart = addMonths(monthStart, -1);
  const chartStart = addDays(startOfDay(now), -29);
  const revenueWhere = { ...scope, ...REVENUE_WHERE };

  const [
    monthRevenue,
    prevRevenue,
    monthOrders,
    customerCount,
    newCustomers,
    activeKocs,
    runningCampaigns,
    openIssues,
    chartOrders,
    statusGroups,
    topMembers,
    recentIssues,
    upcoming,
  ] = await Promise.all([
    db.order.aggregate({ where: { ...revenueWhere, orderDate: { gte: monthStart } }, _sum: { total: true }, _count: true }),
    db.order.aggregate({ where: { ...revenueWhere, orderDate: { gte: prevMonthStart, lt: monthStart } }, _sum: { total: true } }),
    db.order.count({ where: { ...scope, orderDate: { gte: monthStart } } }),
    db.customer.count({ where: scope }),
    db.customer.count({ where: { ...scope, createdAt: { gte: monthStart } } }),
    db.koc.count({ where: { status: "ACTIVE" } }),
    db.kocCampaign.count({ where: { status: "RUNNING" } }),
    db.orderIssue.count({ where: { ...scope, status: { in: ["OPEN", "PROCESSING"] } } }),
    db.order.findMany({
      where: { ...revenueWhere, orderDate: { gte: chartStart } },
      select: { orderDate: true, total: true },
    }),
    db.order.groupBy({ by: ["status"], where: { ...scope, orderDate: { gte: monthStart } }, _count: { _all: true } }),
    db.kocCampaignMember.groupBy({ by: ["kocId"], _sum: { gmv: true, ordersCount: true }, orderBy: { _sum: { gmv: "desc" } }, take: 5 }),
    db.orderIssue.findMany({
      where: { ...scope, status: { in: ["OPEN", "PROCESSING"] } },
      orderBy: { issueDate: "desc" },
      take: 5,
    }),
    getUpcoming(user, 14),
  ]);

  const revenue = monthRevenue._sum.total ?? 0;
  const lastRevenue = prevRevenue._sum.total ?? 0;
  const change = percentChange(revenue, lastRevenue);

  const buckets = new Map<string, number>();
  for (let i = 0; i < 30; i++) buckets.set(formatDayMonth(addDays(chartStart, i)), 0);
  for (const o of chartOrders) {
    const key = formatDayMonth(o.orderDate);
    buckets.set(key, (buckets.get(key) ?? 0) + o.total);
  }
  const chartData = [...buckets].map(([label, value]) => ({ label, value }));
  const chartTotal = chartData.reduce((s, p) => s + p.value, 0);

  const topKocs = await db.koc.findMany({
    where: { id: { in: topMembers.map((m) => m.kocId) } },
    select: { id: true, nickname: true, channelId: true, platform: true, avatarPath: true, followers: true },
  });
  const kocById = new Map(topKocs.map((k) => [k.id, k]));

  const leaderboard = isAdmin(user) ? await getLeaderboard(monthStart) : [];

  return (
    <>
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h2 font-[650]">Chào {user.name.split(" ").pop()}.</h1>
          <p className="mt-2 text-base font-light text-muted">
            Tháng {now.getMonth() + 1}/{now.getFullYear()}
            {isAdmin(user) ? " · toàn bộ tài khoản" : " · khách hàng và đơn của bạn"}
          </p>
        </div>
        <div className="flex gap-2">
          <ButtonLink href="/orders/external/new" variant="primary">Lên đơn ngoài</ButtonLink>
          <ButtonLink href="/koc?add=1" variant="outline">Thêm KOC</ButtonLink>
        </div>
      </header>

      <section className="grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted">Doanh số tháng này</p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="num text-display font-[650]">{formatVnd(revenue)}</p>
            {change !== null ? (
              <span className={`num text-sm font-semibold ${change >= 0 ? "text-success" : "text-danger"}`}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(1).replace(".", ",")}% so với tháng trước
              </span>
            ) : null}
          </div>
          <p className="num mt-1 text-sm text-muted">
            {formatNumber(monthRevenue._count)} đơn có doanh thu · tháng trước {formatVnd(lastRevenue)}
          </p>
          <div className="mt-6">
            <RevenueChart data={chartData} />
            <p className="num mt-2 text-xs text-faint">30 ngày gần nhất · {formatVnd(chartTotal)} (không tính đơn hủy, hoàn)</p>
          </div>
        </div>

        <div className="min-w-0">
          <SectionTitle
            title="Sắp tới."
            action={
              <Link href="/notifications" className="text-sm font-semibold text-muted hover:text-ink">
                Thông báo
              </Link>
            }
          />
          <UpcomingList items={upcoming.slice(0, 6)} empty="Không có sinh nhật, ngày lễ hay ngày sale nào trong 14 ngày tới." />
        </div>
      </section>

      <div className="mt-12">
        <StatStrip>
          <Stat label="Đơn trong tháng" value={formatNumber(monthOrders)} note={statusGroups.length ? summarizeStatus(statusGroups) : "Chưa có đơn"} />
          <Stat label="Khách hàng" value={formatNumber(customerCount)} note={`+${newCustomers} khách mới tháng này`} />
          <Stat label="KOC đang hợp tác" value={formatNumber(activeKocs)} note={`${runningCampaigns} chiến dịch đang chạy`} />
          <Stat
            label="Khiếu nại / tráo chưa xong"
            value={formatNumber(openIssues)}
            note={openIssues > 0 ? "Cần xử lý" : "Không có tồn đọng"}
            noteTone={openIssues > 0 ? "danger" : "success"}
          />
        </StatStrip>
      </div>

      <section className="mt-12 grid gap-10 xl:grid-cols-2">
        <div className="min-w-0">
          <SectionTitle
            title="KOC mang về nhiều nhất."
            action={<ButtonLink href="/koc/campaigns" variant="soft" size="sm">Chiến dịch <ArrowUpRight /></ButtonLink>}
          />
          {topMembers.length === 0 ? (
            <p className="rounded-sm bg-canvas-soft px-5 py-6 text-sm text-muted">Chưa có GMV nào được ghi nhận trong chiến dịch KOC.</p>
          ) : (
            <ul className="flex flex-col">
              {topMembers.map((m, i) => {
                const koc = kocById.get(m.kocId);
                if (!koc) return null;
                return (
                  <li key={m.kocId} className="border-t border-hairline-soft first:border-t-0">
                    <Link href={`/koc/${koc.id}`} className="-mx-3 flex items-center gap-4 rounded-sm px-3 py-3 hover:bg-canvas-soft">
                      <span className="num w-4 text-sm font-semibold text-faint">{i + 1}</span>
                      <KocAvatar src={koc.avatarPath ? `/api/avatar/${koc.id}` : null} name={koc.nickname} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{koc.nickname}</p>
                        <p className="truncate text-[13px] text-muted">
                          {kocSubtitle(koc)} · {tierOf(koc.followers).label}
                        </p>
                      </div>
                      <div className="num text-right">
                        <p className="font-semibold">{formatVnd(m._sum.gmv ?? 0)}</p>
                        <p className="text-xs text-muted">{formatNumber(m._sum.ordersCount ?? 0)} đơn</p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          <SectionTitle
            title="Khiếu nại & tráo hàng."
            action={<ButtonLink href="/orders/issues" variant="soft" size="sm">Xem tất cả <ArrowUpRight /></ButtonLink>}
          />
          {recentIssues.length === 0 ? (
            <p className="rounded-sm bg-canvas-soft px-5 py-6 text-sm text-muted">Không có khiếu nại nào đang mở.</p>
          ) : (
            <ul className="flex flex-col">
              {recentIssues.map((issue) => (
                <li key={issue.id} className="flex items-center gap-4 border-t border-hairline-soft py-3 first:border-t-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{issue.reason}</p>
                    <p className="num truncate text-[13px] text-muted">
                      {issue.platform} · #{issue.orderCode}
                      {issue.customerName ? ` · ${issue.customerName}` : ""}
                    </p>
                  </div>
                  <LabelBadge map={issueType} value={issue.type} />
                  <LabelBadge map={issueStatus} value={issue.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {isAdmin(user) ? (
        <section className="mt-12">
          <SectionTitle
            title="Hiệu quả theo tài khoản Marketing."
            action={<ButtonLink href="/users" variant="soft" size="sm">Quản lý tài khoản <ArrowUpRight /></ButtonLink>}
          />
          <Card className="overflow-hidden border-0">
            <Table>
              <thead>
                <tr>
                  <Th>Tài khoản</Th>
                  <Th align="right">Khách hàng</Th>
                  <Th align="right">Khách sỉ</Th>
                  <Th align="right">Đơn tháng này</Th>
                  <Th align="right">Doanh số tháng này</Th>
                  <Th align="right">KOC phụ trách</Th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row, i) => (
                  <tr key={row.id}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{row.name}</span>
                        {i === 0 && row.customers > 0 ? <Badge tone="accent">Nhiều khách nhất</Badge> : null}
                      </div>
                      <span className="text-xs text-muted">@{row.username}</span>
                    </Td>
                    <Td align="right" className="font-semibold">{formatNumber(row.customers)}</Td>
                    <Td align="right">{formatNumber(row.wholesale)}</Td>
                    <Td align="right">{formatNumber(row.orders)}</Td>
                    <Td align="right">{formatVnd(row.revenue)}</Td>
                    <Td align="right">{formatNumber(row.kocs)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </section>
      ) : null}
    </>
  );
}

function summarizeStatus(groups: { status: string; _count: { _all: number } }[]) {
  const get = (s: string) => groups.find((g) => g.status === s)?._count._all ?? 0;
  const pending = get("NEW") + get("CONFIRMED") + get("SHIPPING");
  const done = get("DELIVERED");
  const lost = get("CANCELLED") + get("RETURNED");
  return `${pending} đang xử lý · ${done} ${orderStatus.DELIVERED.label.toLowerCase()} · ${lost} hủy/hoàn`;
}

async function getLeaderboard(monthStart: Date) {
  const users = await db.user.findMany({
    where: { role: "MARKETING" },
    select: { id: true, name: true, username: true },
  });
  const [customers, wholesale, orders, kocs] = await Promise.all([
    db.customer.groupBy({ by: ["ownerId"], _count: { _all: true } }),
    db.customer.groupBy({ by: ["ownerId"], where: { type: "WHOLESALE" }, _count: { _all: true } }),
    db.order.groupBy({
      by: ["ownerId"],
      where: { orderDate: { gte: monthStart }, ...REVENUE_WHERE },
      _count: { _all: true },
      _sum: { total: true },
    }),
    db.koc.groupBy({ by: ["ownerId"], _count: { _all: true } }),
  ]);
  const find = <T extends { ownerId: number | null }>(rows: T[], id: number) => rows.find((r) => r.ownerId === id);

  return users
    .map((u) => ({
      ...u,
      customers: find(customers, u.id)?._count._all ?? 0,
      wholesale: find(wholesale, u.id)?._count._all ?? 0,
      orders: find(orders, u.id)?._count._all ?? 0,
      revenue: find(orders, u.id)?._sum.total ?? 0,
      kocs: find(kocs, u.id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.customers - a.customers || b.revenue - a.revenue);
}
