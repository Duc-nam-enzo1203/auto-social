import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileSpreadsheet, Pencil, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { addDays, formatDate, formatDayMonth, formatNumber, formatVnd, parseDateInput, startOfDay, startOfMonth, toDateInput } from "@/lib/format";
import { REVENUE_WHERE, orderChannels, orderStatus } from "@/lib/labels";
import { PAGE_SIZE, orderKindFilters, orderWhere, pageParam, param, toQueryString } from "@/lib/queries";
import { ButtonLink, EmptyState, LabelBadge, OrderKindBadge, PageHeader, Pagination, SectionTitle, Stat, StatStrip, Table, Td, Th, buttonClass } from "@/components/ui";
import { FilterDate, FilterForm, FilterSelect } from "@/components/client/filter-form";
import { CountBarChart, RevenueChart } from "@/components/client/charts";
import { CopyText } from "@/components/client/copy-text";

export const metadata: Metadata = { title: "Tổng quan đơn hàng" };

export default async function OrdersOverviewPage({ searchParams }: PageProps<"/orders">) {
  const user = await requireUser();
  const raw = await searchParams;
  const today = startOfDay(new Date());
  const from = parseDateInput(param(raw, "from")) ?? startOfMonth(today);
  const to = parseDateInput(param(raw, "to")) ?? today;
  const sp = { ...raw, from: toDateInput(from), to: toDateInput(to) };
  const page = pageParam(sp);
  const where = orderWhere(user, sp);
  const kind = param(sp, "kind");
  const exchangeOnly = kind === "EXCHANGE";
  // Filtering on exchanges shows their own totals; otherwise exchanges stay out of revenue.
  const revenueWhere = exchangeOnly ? { ...where, status: REVENUE_WHERE.status } : { ...where, ...REVENUE_WHERE };

  const [orders, total, agg, exchangeAgg, codGroups, statusGroups, channelGroups, daily, topItems, issueCount, owners] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: [{ orderDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { owner: { select: { name: true } }, _count: { select: { items: true } } },
    }),
    db.order.count({ where }),
    db.order.aggregate({ where: revenueWhere, _sum: { total: true, discount: true }, _count: true }),
    db.order.aggregate({ where: { ...where, ...REVENUE_WHERE, isExchange: true }, _sum: { total: true }, _count: true }),
    db.order.groupBy({
      by: ["status"],
      where: { ...where, paymentMethod: "COD", status: { not: "CANCELLED" }, total: { gt: 0 } },
      _sum: { total: true },
      _count: { _all: true },
    }),
    db.order.groupBy({ by: ["status"], where, _count: { _all: true } }),
    db.order.groupBy({ by: ["channel"], where: revenueWhere, _count: { _all: true }, _sum: { total: true }, orderBy: { _sum: { total: "desc" } } }),
    db.order.findMany({ where: revenueWhere, select: { orderDate: true, total: true } }),
    db.orderItem.groupBy({
      by: ["productName"],
      where: { order: revenueWhere },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 6,
    }),
    db.orderIssue.count({ where: { ...(isAdmin(user) ? {} : { ownerId: user.id }), issueDate: { gte: from, lt: addDays(to, 1) } } }),
    isAdmin(user) ? db.user.findMany({ where: { active: true }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);

  const revenue = agg._sum.total ?? 0;
  const codOf = (match: (status: string) => boolean) =>
    codGroups.filter((g) => match(g.status)).reduce((s, g) => ({ sum: s.sum + (g._sum.total ?? 0), count: s.count + g._count._all }), { sum: 0, count: 0 });
  const codAll = codOf(() => true);
  const codCollected = codOf((s) => s === "DELIVERED");
  const codReturned = codOf((s) => s === "RETURNED");
  const codPending = codOf((s) => s !== "DELIVERED" && s !== "RETURNED");
  const lost = statusGroups.filter((g) => g.status === "CANCELLED" || g.status === "RETURNED").reduce((s, g) => s + g._count._all, 0);
  const days = Math.min(120, Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1);
  const buckets = new Map<string, { value: number; count: number }>();
  for (let i = 0; i < days; i++) buckets.set(formatDayMonth(addDays(from, i)), { value: 0, count: 0 });
  for (const o of daily) {
    const b = buckets.get(formatDayMonth(o.orderDate));
    if (b) {
      b.value += o.total;
      b.count += 1;
    }
  }
  const revenueSeries = [...buckets].map(([label, b]) => ({ label, value: b.value }));
  const countSeries = [...buckets].map(([label, b]) => ({ label, value: b.count }));
  const qs = toQueryString(sp, { page: undefined });

  return (
    <>
      <PageHeader
        title="Đơn hàng."
        description={`Tổng hợp đơn ngoài từ ${formatDate(from)} đến ${formatDate(to)}.`}
        actions={
          <>
            <form action="/api/export/cod" method="get" className="flex items-center gap-2">
              <input
                type="month"
                name="month"
                defaultValue={toDateInput(from).slice(0, 7)}
                aria-label="Tháng đối soát"
                className="field h-10 min-h-10 w-auto rounded-full py-0 text-[13px]"
              />
              {param(sp, "owner") ? <input type="hidden" name="owner" value={param(sp, "owner")} /> : null}
              {kind ? <input type="hidden" name="kind" value={kind} /> : null}
              <button type="submit" className={buttonClass("outline")} title="File Excel COD của tháng: đã thu, chưa thu, hoàn">
                <FileSpreadsheet /> Đối soát COD
              </button>
            </form>
            <a href={`/api/export/orders${qs}`} className={buttonClass("outline")}>
              <Download /> Xuất Excel
            </a>
            <ButtonLink href="/orders/external/new"><Plus /> Lên đơn</ButtonLink>
          </>
        }
      />

      <div className="mb-8">
        <FilterForm searchPlaceholder="Mã đơn, tên khách, SĐT" q={param(sp, "q")}>
          <FilterDate name="from" label="Từ ngày" value={sp.from} />
          <FilterDate name="to" label="Đến ngày" value={sp.to} />
          <FilterSelect name="status" label="Trạng thái" value={param(sp, "status")} options={Object.entries(orderStatus).map(([value, v]) => ({ value, label: v.label }))} />
          <FilterSelect name="channel" label="Kênh bán" value={param(sp, "channel")} options={orderChannels.map((c) => ({ value: c, label: c }))} />
          <FilterSelect name="kind" label="Loại đơn" value={kind} options={Object.entries(orderKindFilters).map(([value, k]) => ({ value, label: k.label }))} />
          {isAdmin(user) ? (
            <FilterSelect name="owner" label="Tất cả tài khoản" value={param(sp, "owner")} options={owners.map((o) => ({ value: String(o.id), label: o.name }))} />
          ) : null}
        </FilterForm>
      </div>

      <StatStrip>
        <Stat
          label={exchangeOnly ? "Tiền đổi trả" : "Doanh số"}
          value={formatVnd(revenue)}
          note={
            exchangeOnly
              ? `${formatNumber(agg._count)} đơn đổi trả, không tính vào doanh số`
              : `${formatNumber(agg._count)} đơn có doanh thu${!kind && exchangeAgg._count ? ` · đổi trả riêng: ${formatNumber(exchangeAgg._count)} đơn, ${formatVnd(exchangeAgg._sum.total ?? 0)}` : ""}`
          }
        />
        <Stat label="Giá trị trung bình / đơn" value={formatVnd(agg._count ? Math.round(revenue / agg._count) : 0)} note={`Đã giảm giá ${formatVnd(agg._sum.discount ?? 0)}`} />
        <Stat
          label="Hủy / hoàn"
          value={formatNumber(lost)}
          note={total ? `${((lost / total) * 100).toFixed(1).replace(".", ",")}% tổng số đơn` : "—"}
          noteTone={total && lost / total > 0.1 ? "danger" : "muted"}
        />
        <Stat label="Khiếu nại & tráo" value={formatNumber(issueCount)} note={<Link href="/orders/issues" className="underline">Xem chi tiết</Link>} />
      </StatStrip>

      <SectionTitle title="Tiền thu hộ COD." className="mt-12" />
      <StatStrip>
        <Stat label="COD phải thu" value={formatVnd(codAll.sum)} note={`${formatNumber(codAll.count)} đơn COD (trừ đơn hủy)`} />
        <Stat
          label="Đã thu"
          value={formatVnd(codCollected.sum)}
          note={`${formatNumber(codCollected.count)} đơn đã giao${codAll.sum ? ` · ${Math.round((codCollected.sum / codAll.sum) * 100)}%` : ""}`}
          noteTone="success"
        />
        <Stat label="Chưa thu" value={formatVnd(codPending.sum)} note={`${formatNumber(codPending.count)} đơn mới / đang giao`} />
        <Stat
          label="Hoàn, không thu"
          value={formatVnd(codReturned.sum)}
          note={`${formatNumber(codReturned.count)} đơn hoàn`}
          noteTone={codReturned.count ? "danger" : "muted"}
        />
      </StatStrip>

      <section className="mt-12 grid gap-12 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <SectionTitle title="Doanh số theo ngày." />
          <RevenueChart data={revenueSeries} height={260} />
        </div>
        <div className="min-w-0">
          <SectionTitle title="Số đơn theo ngày." />
          <CountBarChart data={countSeries} height={260} />
        </div>
      </section>

      <section className="mt-12 grid gap-12 md:grid-cols-2">
        <div>
          <SectionTitle title="Theo kênh bán." />
          {channelGroups.length === 0 ? (
            <p className="text-sm text-muted">Chưa có dữ liệu.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {channelGroups.map((g) => {
                const value = g._sum.total ?? 0;
                return (
                  <li key={g.channel}>
                    <div className="num flex justify-between text-sm">
                      <span className="font-semibold">{g.channel}</span>
                      <span className="text-muted">
                        {formatNumber(g._count._all)} đơn · <span className="font-semibold text-ink">{formatVnd(value)}</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas-soft">
                      <div className="h-full rounded-full bg-ink" style={{ width: `${revenue ? (value / revenue) * 100 : 0}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div>
          <SectionTitle title="Sản phẩm bán chạy." />
          {topItems.length === 0 ? (
            <p className="text-sm text-muted">Chưa có dữ liệu.</p>
          ) : (
            <ol className="flex flex-col">
              {topItems.map((item, i) => (
                <li key={item.productName} className="num flex items-center gap-3 border-t border-hairline-soft py-2.5 text-sm first:border-t-0">
                  <span className="w-4 font-semibold text-faint">{i + 1}</span>
                  <span className="flex-1 truncate font-semibold">{item.productName}</span>
                  <span className="text-muted">{formatNumber(item._sum.quantity ?? 0)} sản phẩm</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      <section className="mt-12">
        <SectionTitle title="Tất cả đơn." action={<span className="num text-sm text-muted">{formatNumber(total)} đơn</span>} />
        {orders.length === 0 ? (
          <EmptyState title="Không có đơn nào khớp bộ lọc." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Ngày</Th>
                <Th>Mã đơn</Th>
                <Th>Khách hàng</Th>
                <Th>Kênh</Th>
                <Th align="right">Tổng tiền</Th>
                <Th>Trạng thái</Th>
                {isAdmin(user) ? <Th>Phụ trách</Th> : null}
                <Th><span className="sr-only">Sửa</span></Th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <Td className="whitespace-nowrap">
                    <Link href={`/orders/external?date=${toDateInput(o.orderDate)}`} className="hover:underline">{formatDate(o.orderDate)}</Link>
                  </Td>
                  <Td className="font-semibold whitespace-nowrap">
                    {o.code}
                    <OrderKindBadge order={o} className="ml-2" />
                  </Td>
                  <Td>
                    <span className="font-semibold">{o.customerName}</span>
                    <span className="block text-xs text-muted">
                      {o._count.items} sản phẩm · {o.phone ? <CopyText value={o.phone} label="Sao chép SĐT" /> : "—"}
                    </span>
                  </Td>
                  <Td>{o.channel}</Td>
                  <Td align="right" className="font-semibold whitespace-nowrap">{formatVnd(o.total)}</Td>
                  <Td><LabelBadge map={orderStatus} value={o.status} /></Td>
                  {isAdmin(user) ? <Td className="whitespace-nowrap text-muted">{o.owner.name}</Td> : null}
                  <Td align="right">
                    <Link href={`/orders/${o.id}`} className={buttonClass("ghost", "sm", "size-9 px-0")} aria-label={`Sửa đơn ${o.code}`}>
                      <Pencil />
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/orders${toQueryString(sp, { page: p })}`} />
      </section>
    </>
  );
}
