import type { Metadata } from "next";
import Link from "next/link";
import { Award, Download, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatDate, formatNumber, formatVnd } from "@/lib/format";
import { REVENUE_WHERE, customerType } from "@/lib/labels";
import { getLoyaltyConfig, pointsOf, tierFor, withTierFilter } from "@/lib/loyalty";
import { PAGE_SIZE, customerWhere, pageParam, param, toQueryString } from "@/lib/queries";
import { Badge, EmptyState, LabelBadge, PageHeader, Pagination, PersonAvatar, Table, Td, Th, buttonClass } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { CopyText } from "@/components/client/copy-text";
import { FilterForm, FilterSelect } from "@/components/client/filter-form";
import { ImportDialog } from "@/components/client/import-dialog";
import { SelectAllCheckbox } from "@/components/client/bulk-select";
import { importData } from "../import-actions";
import { saveCustomer } from "./actions";
import { CustomerFields } from "./customer-fields";
import { CustomerBulkForm } from "./bulk-actions";

export const metadata: Metadata = { title: "Khách hàng" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = pageParam(sp);
  const loyalty = await getLoyaltyConfig();
  const where = await withTierFilter(customerWhere(user, sp), param(sp, "tier"), loyalty);

  const [customers, total, owners, sources] = await Promise.all([
    db.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { owner: { select: { name: true } } },
    }),
    db.customer.count({ where }),
    isAdmin(user) ? db.user.findMany({ where: { active: true }, select: { id: true, name: true } }) : Promise.resolve(null),
    db.customer.findMany({
      where: { source: { not: null }, ...(isAdmin(user) ? {} : { ownerId: user.id }) },
      distinct: ["source"],
      select: { source: true },
      take: 100,
    }),
  ]);

  const [stats, points] = await Promise.all([
    db.order.groupBy({
      by: ["customerId"],
      where: { customerId: { in: customers.map((c) => c.id) }, ...REVENUE_WHERE },
      _sum: { total: true },
      _count: { _all: true },
      _max: { orderDate: true },
    }),
    pointsOf(customers, loyalty),
  ]);
  const statOf = new Map(stats.map((s) => [s.customerId, s]));
  const qs = toQueryString(sp, { page: undefined });
  const hasTiers = loyalty.tiers.length > 0;

  return (
    <>
      <PageHeader
        title="Khách hàng."
        description={isAdmin(user) ? "Toàn bộ khách hàng của các tài khoản Marketing." : "Khách hàng do bạn phụ trách. Tài khoản khác không xem được danh sách này."}
        actions={
          <>
            <Link href="/customers/loyalty" className={buttonClass("outline")}>
              <Award /> Tích điểm
            </Link>
            <a href={`/api/export/customers${qs}`} className={buttonClass("outline")}>
              <Download /> Xuất Excel
            </a>
            <ImportDialog title="Nhập khách hàng từ Excel" action={importData.bind(null, "customers")} templateHref="/api/import-template/customers" />
            <ModalForm title="Thêm khách hàng" trigger={<><Plus /> Thêm khách</>} action={saveCustomer.bind(null, null)} width={600}>
              <CustomerFields owners={owners} currentUserId={user.id} />
            </ModalForm>
          </>
        }
      />

      <div className="mb-5">
        <FilterForm searchPlaceholder="Tên, SĐT, email" q={param(sp, "q")}>
          <FilterSelect name="type" label="Loại khách" value={param(sp, "type")} options={Object.entries(customerType).map(([value, v]) => ({ value, label: v.label }))} />
          {hasTiers ? (
            <FilterSelect
              name="tier"
              label="Tất cả hạng"
              value={param(sp, "tier")}
              options={[...loyalty.tiers.map((t) => ({ value: String(t.id), label: t.name })), { value: "none", label: "Chưa có hạng" }]}
            />
          ) : null}
          {owners ? (
            <FilterSelect name="owner" label="Tất cả tài khoản" value={param(sp, "owner")} options={owners.map((o) => ({ value: String(o.id), label: o.name }))} />
          ) : null}
        </FilterForm>
      </div>

      {customers.length === 0 ? (
        <EmptyState title={qs ? "Không có khách khớp bộ lọc." : "Chưa có khách hàng nào."}>
          Khách được thêm tự động khi bạn lên đơn ngoài, hoặc bấm “Thêm khách”.
        </EmptyState>
      ) : (
        <CustomerBulkForm owners={owners} sources={sources.map((s) => s.source!).filter(Boolean)}>
          <Table>
            <thead>
              <tr>
                <Th className="w-10"><SelectAllCheckbox /></Th>
                <Th>Khách hàng</Th>
                <Th>Loại</Th>
                <Th align="right">Điểm</Th>
                <Th align="right">Số đơn</Th>
                <Th align="right">Tổng mua</Th>
                <Th>Đơn gần nhất</Th>
                <Th>Sinh nhật</Th>
                {owners ? <Th>Phụ trách</Th> : null}
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => {
                const s = statOf.get(c.id);
                const pts = points.get(c.id) ?? 0;
                const tier = tierFor(pts, loyalty.tiers);
                return (
                  <tr key={c.id} className="group hover:bg-canvas-soft/60">
                    <Td>
                      <input type="checkbox" name="ids" value={c.id} aria-label={`Chọn ${c.name}`} className="size-4 accent-ink" />
                    </Td>
                    <Td>
                      <div className="flex items-center gap-3">
                        <Link href={`/customers/${c.id}`} aria-hidden tabIndex={-1}>
                          <PersonAvatar name={c.name} />
                        </Link>
                        <span className="min-w-0">
                          <Link href={`/customers/${c.id}`} className="block max-w-[260px] truncate font-semibold group-hover:underline">{c.name}</Link>
                          <span className="block text-xs text-muted">
                            {c.phone ? <CopyText value={c.phone} label="Sao chép SĐT" /> : "—"}
                            {c.source ? ` · ${c.source}` : ""}
                          </span>
                        </span>
                      </div>
                    </Td>
                    <Td><LabelBadge map={customerType} value={c.type} /></Td>
                    <Td align="right" className="whitespace-nowrap">
                      <span className="font-semibold">{formatNumber(pts)}</span>
                      {tier ? (
                        <Badge tone="accent" className="ml-2">
                          {tier.name}{tier.discountPercent ? ` −${tier.discountPercent}%` : ""}
                        </Badge>
                      ) : null}
                    </Td>
                    <Td align="right">{formatNumber(s?._count._all ?? 0)}</Td>
                    <Td align="right" className="font-semibold whitespace-nowrap">{formatVnd(s?._sum.total ?? 0)}</Td>
                    <Td className="whitespace-nowrap text-muted">{s?._max.orderDate ? formatDate(s._max.orderDate) : "—"}</Td>
                    <Td className="whitespace-nowrap text-muted">{c.birthday ? formatDate(c.birthday) : "—"}</Td>
                    {owners ? <Td className="whitespace-nowrap text-muted">{c.owner.name}</Td> : null}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </CustomerBulkForm>
      )}
      <div className="mt-3 flex justify-end"><Badge>{formatNumber(total)} khách</Badge></div>
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/customers${toQueryString(sp, { page: p })}`} />
    </>
  );
}
