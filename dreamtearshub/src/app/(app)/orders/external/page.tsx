import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Download, Pencil, Plus, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, ownerScope, requireUser } from "@/lib/auth";
import { addDays, formatNumber, formatVnd, parseDateInput, startOfDay, toDateInput, weekdayName } from "@/lib/format";
import { countsAsRevenue, isActiveOrder, orderStatus, paymentMethods } from "@/lib/labels";
import { intParam, param } from "@/lib/queries";
import { ButtonLink, EmptyState, OrderKindBadge, PageHeader, Table, Td, Th, buttonClass } from "@/components/ui";
import { InlineStatus } from "@/components/client/inline-status";
import { CopyText } from "@/components/client/copy-text";
import { FilterForm, FilterSelect } from "@/components/client/filter-form";
import { getSettings } from "@/lib/settings";
import { setOrderStatus } from "../actions";
import { SyncSheetButton } from "./sync-sheet-button";

export const metadata: Metadata = { title: "Đơn ngoài" };

export default async function ExternalOrdersPage({ searchParams }: PageProps<"/orders/external">) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = startOfDay(new Date());
  const day = parseDateInput(param(sp, "date")) ?? today;
  const nextDay = addDays(day, 1);
  const owner = intParam(sp, "owner");
  const scope = ownerScope(user, owner);

  const stripStart = addDays(day, -10);
  const stripEnd = addDays(day, 4);

  const [orders, stripOrders, owners, settings] = await Promise.all([
    db.order.findMany({
      where: { ...scope, orderDate: { gte: day, lt: nextDay } },
      include: {
        items: true,
        koc: { select: { id: true, nickname: true } },
        owner: { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.order.findMany({
      where: { ...scope, orderDate: { gte: stripStart, lt: stripEnd } },
      select: { orderDate: true, total: true, status: true },
    }),
    isAdmin(user) ? db.user.findMany({ where: { active: true }, select: { id: true, name: true } }) : Promise.resolve([]),
    getSettings(),
  ]);

  const strip = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(stripStart, i);
    const key = toDateInput(date);
    const list = stripOrders.filter((o) => toDateInput(o.orderDate) === key);
    return { date, key, count: list.length };
  });

  const activeOrders = orders.filter(isActiveOrder);
  const revenue = orders.filter(countsAsRevenue).reduce((s, o) => s + o.total, 0);
  const exchanges = activeOrders.filter((o) => o.isExchange);
  const exchangeTotal = exchanges.reduce((s, o) => s + o.total, 0);
  const dayKey = toDateInput(day);
  const ownerQs = owner ? `&owner=${owner}` : "";

  return (
    <>
      <PageHeader
        title="Đơn ngoài."
        description="Đơn bán ngoài sàn, lên theo từng ngày."
        actions={
          <>
            <SyncSheetButton dateKey={dayKey} configured={Boolean(settings.appsScriptUrl)} />
            <a href={`/api/export/orders?from=${dayKey}&to=${dayKey}${ownerQs}`} className={buttonClass("outline")}>
              <Download /> Xuất Excel ngày này
            </a>
            <ButtonLink href={`/orders/external/quick?date=${dayKey}`} variant="outline">
              <Sparkles /> Lên đơn nhanh
            </ButtonLink>
            <ButtonLink href={`/orders/external/new?date=${dayKey}`}>
              <Plus /> Lên đơn
            </ButtonLink>
          </>
        }
      />

      <nav aria-label="Chọn ngày" className="mb-8 flex items-center gap-2">
        <Link href={`?date=${toDateInput(addDays(day, -1))}${ownerQs}`} className={buttonClass("ghost", "sm", "size-10 shrink-0 px-0")} aria-label="Ngày trước">
          <ChevronLeft />
        </Link>
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
          {strip.map((d) => {
            const active = d.key === dayKey;
            const isToday = d.key === toDateInput(today);
            return (
              <Link
                key={d.key}
                href={`?date=${d.key}${ownerQs}`}
                aria-current={active ? "date" : undefined}
                className="group flex shrink-0 flex-col items-center gap-1.5"
              >
                <span
                  className={clsx(
                    "squircle flex size-14 flex-col items-center justify-center leading-none transition-colors",
                    active ? "bg-ink text-white" : "bg-canvas-soft group-hover:bg-hairline",
                  )}
                >
                  <span className="num text-[20px] font-[650]">{d.date.getDate()}</span>
                  <span className={clsx("mt-1 text-[10px] font-semibold", active ? "text-white/70" : "text-muted")}>
                    {isToday ? "Hôm nay" : `Th${d.date.getMonth() + 1}`}
                  </span>
                </span>
                <span className={clsx("num text-xs", d.count ? "font-semibold text-ink" : "text-faint")}>
                  {d.count ? `${d.count} đơn` : "—"}
                </span>
              </Link>
            );
          })}
        </div>
        <Link href={`?date=${toDateInput(addDays(day, 1))}${ownerQs}`} className={buttonClass("ghost", "sm", "size-10 shrink-0 px-0")} aria-label="Ngày sau">
          <ChevronRight />
        </Link>
      </nav>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-h4 font-[650]">
            {weekdayName(day)}, {day.toLocaleDateString("vi-VN")}
          </h2>
          <p className="num mt-1 text-sm text-muted">
            {formatNumber(orders.length)} đơn · doanh số {formatVnd(revenue)}
            {exchanges.length ? ` · đổi trả ${exchanges.length} đơn, ${formatVnd(exchangeTotal)}` : ""}
            {orders.length - activeOrders.length > 0 ? ` · ${orders.length - activeOrders.length} hủy/hoàn` : ""}
          </p>
        </div>
        <FilterForm>
          <input type="date" name="date" key={dayKey} defaultValue={dayKey} aria-label="Chọn ngày" className="field h-10 min-h-10 w-auto rounded-full py-0 text-[13px]" />
          {isAdmin(user) ? (
            <FilterSelect name="owner" label="Tất cả tài khoản" value={param(sp, "owner")} options={owners.map((o) => ({ value: String(o.id), label: o.name }))} />
          ) : null}
        </FilterForm>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          title="Chưa có đơn nào trong ngày."
          action={<ButtonLink href={`/orders/external/new?date=${dayKey}`}><Plus /> Lên đơn ngày {day.getDate()}/{day.getMonth() + 1}</ButtonLink>}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Khách hàng</Th>
              <Th>Địa chỉ</Th>
              <Th>Sản phẩm</Th>
              <Th>Ghi chú</Th>
              <Th align="right">Tổng tiền</Th>
              <Th>Trạng thái</Th>
              {isAdmin(user) ? <Th>Phụ trách</Th> : null}
              <Th><span className="sr-only">Sửa</span></Th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="align-top">
                <Td className="min-w-[160px]">
                  {o.customerId ? (
                    <Link href={`/customers/${o.customerId}`} className="font-semibold hover:underline">{o.customerName}</Link>
                  ) : (
                    <span className="font-semibold">{o.customerName}</span>
                  )}
                  <span className="block text-xs text-muted">{o.phone ? <CopyText value={o.phone} label="Sao chép SĐT" /> : "—"}</span>
                  <OrderKindBadge order={o} className="mt-1" />
                </Td>
                <Td className="max-w-[240px] min-w-[160px] text-[13px]">
                  {o.address ? <span className="line-clamp-3">{o.address}</span> : <span className="text-faint">—</span>}
                </Td>
                <Td className="max-w-[240px]">
                  <span className="line-clamp-3">
                    {o.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}
                  </span>
                  {o.koc ? <span className="mt-0.5 block text-xs text-muted">KOC: {o.koc.nickname}</span> : null}
                </Td>
                <Td className="max-w-[220px] min-w-[140px] text-[13px]">
                  {o.note ? <span className="line-clamp-3 whitespace-pre-line">{o.note}</span> : <span className="text-faint">—</span>}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  <span className="font-semibold">{formatVnd(o.total)}</span>
                  <span className="block text-xs text-muted">{paymentMethods[o.paymentMethod] ?? o.paymentMethod}</span>
                </Td>
                <Td><InlineStatus value={o.status} map={orderStatus} action={setOrderStatus.bind(null, o.id)} /></Td>
                {isAdmin(user) ? <Td className="whitespace-nowrap text-muted">{o.owner.name}</Td> : null}
                <Td align="right">
                  <Link href={`/orders/${o.id}`} className={buttonClass("ghost", "sm", "size-9 px-0")} aria-label={`Sửa đơn của ${o.customerName}`}>
                    <Pencil />
                  </Link>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
