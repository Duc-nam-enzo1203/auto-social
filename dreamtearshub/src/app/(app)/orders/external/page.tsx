import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Download, Plus, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, ownerScope, requireUser } from "@/lib/auth";
import { addDays, formatNumber, formatVnd, parseDateInput, startOfDay, toDateInput, weekdayName } from "@/lib/format";
import { countsAsRevenue, isActiveOrder } from "@/lib/labels";
import { intParam, param } from "@/lib/queries";
import { ButtonLink, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { FilterForm, FilterSelect } from "@/components/client/filter-form";
import { getSettings } from "@/lib/settings";
import { SyncSheetButton } from "./sync-sheet-button";
import { ExternalOrdersTable } from "./external-orders-table";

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
        <ExternalOrdersTable
          orders={orders.map((o) => ({
            id: o.id,
            customerId: o.customerId,
            customerName: o.customerName,
            phone: o.phone,
            address: o.address,
            note: o.note,
            total: o.total,
            paymentMethod: o.paymentMethod,
            status: o.status,
            isExchange: o.isExchange,
            exchangeFee: o.exchangeFee,
            isKoc: o.isKoc,
            items: o.items.map((i) => ({ id: i.id, productName: i.productName, quantity: i.quantity })),
            koc: o.koc,
            owner: o.owner,
          }))}
          isAdmin={isAdmin(user)}
          owners={owners}
          dayKey={dayKey}
        />
      )}
    </>
  );
}
