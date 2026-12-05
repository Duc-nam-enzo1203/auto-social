import { db } from "@/lib/db";
import { getCurrentUser, ownerScope } from "@/lib/auth";
import { EXPORT_LIMIT, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse, type FooterRow } from "@/lib/excel";
import { addMonths, parseDateInput, startOfMonth, toDateInput } from "@/lib/format";
import { orderStatus, paymentMethods } from "@/lib/labels";
import { orderKindFilters } from "@/lib/queries";

type Collection = "COLLECTED" | "PENDING" | "RETURNED";

const collectionOf = (status: string): Collection => (status === "DELIVERED" ? "COLLECTED" : status === "RETURNED" ? "RETURNED" : "PENDING");
const collectionLabel: Record<Collection, string> = { COLLECTED: "Đã thu", PENDING: "Chưa thu", RETURNED: "Hoàn, không thu" };
const kindOf = (o: { isExchange: boolean; isKoc: boolean }) => (o.isExchange ? "Đổi trả" : o.isKoc ? "Gửi KOC" : "Đơn bán");

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const url = new URL(request.url);
  const month = url.searchParams.get("month") ?? "";
  const from = startOfMonth(parseDateInput(/^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null) ?? new Date());
  const to = addMonths(from, 1);
  const owner = Number(url.searchParams.get("owner")) || undefined;

  const orders = await db.order.findMany({
    where: { ...ownerScope(user, owner), ...(orderKindFilters[url.searchParams.get("kind") ?? ""]?.where ?? {}), orderDate: { gte: from, lt: to }, status: { not: "CANCELLED" } },
    orderBy: [{ orderDate: "asc" }, { code: "asc" }],
    take: EXPORT_LIMIT,
    include: { items: true, owner: { select: { name: true } }, koc: { select: { nickname: true } } },
  });

  const rows = orders.map((o) => {
    const collection = collectionOf(o.status);
    const cod = o.paymentMethod === "COD" ? o.total : 0;
    return {
      ...o,
      kind: kindOf(o),
      collection,
      cod,
      collected: collection === "COLLECTED" ? cod : 0,
      pending: collection === "PENDING" ? cod : 0,
      returned: collection === "RETURNED" ? cod : 0,
    };
  });
  type Row = (typeof rows)[number];

  const sum = (list: Row[], key: "cod" | "collected" | "pending" | "returned") => list.reduce((s, r) => s + r[key], 0);
  const summary = (label: string, list: Row[]): FooterRow => ({
    "Mã đơn": label,
    "Khách hàng": `${list.length} đơn`,
    "COD phải thu": sum(list, "cod"),
    "Đã thu": sum(list, "collected"),
    "Chưa thu": sum(list, "pending"),
    "Hoàn": sum(list, "returned"),
  });
  const footer = [
    summary("TỔNG CỘNG", rows),
    summary("Đơn bán", rows.filter((r) => r.kind === "Đơn bán")),
    summary("Đổi trả", rows.filter((r) => r.kind === "Đổi trả")),
    summary("Gửi KOC", rows.filter((r) => r.kind === "Gửi KOC")),
  ];

  const buffer = await buildWorkbook<Row>(
    `COD ${toDateInput(from).slice(0, 7)}`,
    [
      { header: "Ngày", width: 12, numFmt: DATE_FMT, value: (o) => o.orderDate },
      { header: "Mã đơn", width: 16, value: (o) => o.code },
      { header: "Loại đơn", width: 11, value: (o) => (o.isExchange && o.exchangeFee ? `Đổi trả ${o.exchangeFee / 1000}k` : o.kind) },
      { header: "Khách hàng", width: 24, value: (o) => (o.koc && o.koc.nickname !== o.customerName ? `${o.customerName} (KOC ${o.koc.nickname})` : o.customerName) },
      { header: "SĐT", width: 13, value: (o) => o.phone },
      { header: "Địa chỉ", width: 36, value: (o) => o.address },
      { header: "Sản phẩm", width: 40, value: (o) => o.items.map((i) => `${i.sku ?? i.productName} x${i.quantity}`).join("; ") },
      { header: "SL", width: 6, value: (o) => o.items.reduce((s, i) => s + i.quantity, 0) },
      { header: "Thanh toán", width: 12, value: (o) => paymentMethods[o.paymentMethod] ?? o.paymentMethod },
      { header: "Trạng thái đơn", width: 14, value: (o) => orderStatus[o.status]?.label ?? o.status },
      { header: "Tình trạng thu", width: 15, value: (o) => (o.paymentMethod === "COD" && o.cod > 0 ? collectionLabel[o.collection] : "Không thu hộ") },
      { header: "COD phải thu", width: 14, numFmt: MONEY_FMT, value: (o) => o.cod },
      { header: "Đã thu", width: 14, numFmt: MONEY_FMT, value: (o) => o.collected },
      { header: "Chưa thu", width: 14, numFmt: MONEY_FMT, value: (o) => o.pending },
      { header: "Hoàn", width: 14, numFmt: MONEY_FMT, value: (o) => o.returned },
      { header: "Người lên đơn", width: 16, value: (o) => o.owner.name },
      { header: "Ghi chú", width: 30, value: (o) => o.note },
    ],
    rows,
    footer,
  );

  return excelResponse(buffer, `doi-soat-cod-${toDateInput(from).slice(0, 7)}`, { stamp: false });
}
