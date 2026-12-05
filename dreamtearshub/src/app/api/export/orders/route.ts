import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { EXPORT_LIMIT, searchParamsOf, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse } from "@/lib/excel";
import { orderStatus, paymentMethods } from "@/lib/labels";
import { orderWhere } from "@/lib/queries";
import { kocSubtitle } from "@/lib/platforms";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const orders = await db.order.findMany({
    where: orderWhere(user, searchParamsOf(request)),
    orderBy: [{ orderDate: "desc" }, { id: "desc" }],
    take: EXPORT_LIMIT,
    include: { items: true, koc: { select: { channelId: true, platform: true } }, owner: { select: { name: true } } },
  });

  const buffer = await buildWorkbook("Đơn hàng", [
    { header: "Ngày", width: 12, numFmt: DATE_FMT, value: (o) => o.orderDate },
    { header: "Mã đơn", width: 16, value: (o) => o.code },
    { header: "Khách hàng", width: 24, value: (o) => o.customerName },
    { header: "SĐT", width: 14, value: (o) => o.phone },
    { header: "Địa chỉ", width: 36, value: (o) => o.address },
    { header: "Kênh", width: 14, value: (o) => o.channel },
    { header: "Thanh toán", width: 14, value: (o) => paymentMethods[o.paymentMethod] ?? o.paymentMethod },
    { header: "Trạng thái", width: 14, value: (o) => orderStatus[o.status]?.label },
    { header: "Sản phẩm", width: 44, value: (o) => o.items.map((i) => `${i.productName} x${i.quantity}`).join("; ") },
    { header: "Số lượng", width: 10, value: (o) => o.items.reduce((s, i) => s + i.quantity, 0) },
    { header: "Tiền hàng", width: 14, numFmt: MONEY_FMT, value: (o) => o.subtotal },
    { header: "Phí ship", width: 12, numFmt: MONEY_FMT, value: (o) => o.shippingFee },
    { header: "Giảm giá", width: 12, numFmt: MONEY_FMT, value: (o) => o.discount },
    { header: "Tổng tiền", width: 14, numFmt: MONEY_FMT, value: (o) => o.total },
    { header: "Đơn KOC", width: 10, value: (o) => (o.isKoc ? "x" : "") },
    { header: "Khách sỉ", width: 10, value: (o) => (o.isWholesale ? "x" : "") },
    { header: "Đổi trả", width: 10, value: (o) => (o.isExchange ? "x" : "") },
    { header: "Phí đổi", width: 12, numFmt: MONEY_FMT, value: (o) => (o.isExchange ? o.exchangeFee : null) },
    { header: "KOC", width: 18, value: (o) => (o.koc ? kocSubtitle(o.koc) : "") },
    { header: "Người lên đơn", width: 18, value: (o) => o.owner.name },
    { header: "Ghi chú", width: 30, value: (o) => o.note },
  ], orders);

  return excelResponse(buffer, "don-hang");
}
