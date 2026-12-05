import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { EXPORT_LIMIT, searchParamsOf, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse } from "@/lib/excel";
import { REVENUE_WHERE, customerType } from "@/lib/labels";
import { getLoyaltyConfig, pointsOf, tierFor, withTierFilter } from "@/lib/loyalty";
import { customerWhere, param } from "@/lib/queries";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const sp = searchParamsOf(request);
  const loyalty = await getLoyaltyConfig();
  const customers = await db.customer.findMany({
    where: await withTierFilter(customerWhere(user, sp), param(sp, "tier"), loyalty),
    orderBy: { createdAt: "desc" },
    take: EXPORT_LIMIT,
    include: { owner: { select: { name: true } } },
  });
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

  const buffer = await buildWorkbook("Khách hàng", [
    { header: "Tên khách", width: 26, value: (c) => c.name },
    { header: "SĐT", width: 14, value: (c) => c.phone },
    { header: "Email", width: 24, value: (c) => c.email },
    { header: "Loại", width: 10, value: (c) => customerType[c.type]?.label },
    { header: "Sinh nhật", width: 12, numFmt: DATE_FMT, value: (c) => c.birthday },
    { header: "Địa chỉ", width: 36, value: (c) => c.address },
    { header: "Nguồn", width: 14, value: (c) => c.source },
    { header: "Số đơn", width: 10, value: (c) => statOf.get(c.id)?._count._all ?? 0 },
    { header: "Tổng mua", width: 16, numFmt: MONEY_FMT, value: (c) => statOf.get(c.id)?._sum.total ?? 0 },
    { header: "Điểm", width: 10, value: (c) => points.get(c.id) ?? 0 },
    { header: "Hạng", width: 14, value: (c) => tierFor(points.get(c.id) ?? 0, loyalty.tiers)?.name ?? "" },
    { header: "Đơn gần nhất", width: 14, numFmt: DATE_FMT, value: (c) => statOf.get(c.id)?._max.orderDate },
    { header: "Phụ trách", width: 18, value: (c) => c.owner.name },
    { header: "Ghi chú", width: 30, value: (c) => c.note },
  ], customers);

  return excelResponse(buffer, "khach-hang");
}
