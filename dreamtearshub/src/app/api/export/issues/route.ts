import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { EXPORT_LIMIT, searchParamsOf, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse } from "@/lib/excel";
import { issueStatus, issueType } from "@/lib/labels";
import { issueWhere } from "@/lib/queries";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const issues = await db.orderIssue.findMany({
    where: issueWhere(user, searchParamsOf(request)),
    orderBy: { issueDate: "desc" },
    take: EXPORT_LIMIT,
    include: { owner: { select: { name: true } } },
  });

  const buffer = await buildWorkbook("Khiếu nại & tráo", [
    { header: "Ngày", width: 12, numFmt: DATE_FMT, value: (i) => i.issueDate },
    { header: "Loại", width: 12, value: (i) => issueType[i.type]?.label },
    { header: "Trạng thái", width: 14, value: (i) => issueStatus[i.status]?.label },
    { header: "Sàn / nguồn", width: 14, value: (i) => i.platform },
    { header: "Mã đơn", width: 22, value: (i) => i.orderCode },
    { header: "Khách hàng", width: 22, value: (i) => i.customerName },
    { header: "SĐT", width: 14, value: (i) => i.phone },
    { header: "Lý do", width: 36, value: (i) => i.reason },
    { header: "Mô tả", width: 40, value: (i) => i.description },
    { header: "Giá trị", width: 14, numFmt: MONEY_FMT, value: (i) => i.amount },
    { header: "Bằng chứng", width: 36, value: (i) => i.evidenceUrl },
    { header: "Hướng xử lý", width: 36, value: (i) => i.resolution },
    { header: "Người xử lý", width: 18, value: (i) => i.owner.name },
  ], issues);

  return excelResponse(buffer, "khieu-nai");
}
