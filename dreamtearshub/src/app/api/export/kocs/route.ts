import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { EXPORT_LIMIT, searchParamsOf, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse } from "@/lib/excel";
import { kocStatus, tierOf } from "@/lib/labels";
import { memberCost } from "@/lib/campaign-economics";
import { kocWhere } from "@/lib/queries";
import { PLATFORMS, kocHandle, kocProfileUrl, platformOf } from "@/lib/platforms";

export async function GET(request: Request) {
  if (!(await getCurrentUser())) return unauthorized();

  const kocs = await db.koc.findMany({
    where: kocWhere(searchParamsOf(request)),
    orderBy: { followers: "desc" },
    take: EXPORT_LIMIT,
    include: {
      category: { select: { name: true } },
      level: { select: { name: true } },
      owner: { select: { name: true } },
      memberships: { include: { campaign: { select: { name: true, shippingFee: true, commissionRate: true } },
          samples: { select: { quantity: true, unitValue: true } },
        },
      },
    },
  });

  const buffer = await buildWorkbook("KOC", [
    { header: "Nền tảng", width: 12, value: (k) => PLATFORMS[platformOf(k.platform)].label },
    { header: "Kênh", width: 24, value: (k) => kocHandle(k) },
    { header: "Tên hiển thị", width: 28, value: (k) => k.nickname },
    { header: "Link kênh", width: 40, value: (k) => kocProfileUrl(k) },
    { header: "Follower", width: 14, numFmt: "#,##0", value: (k) => k.followers },
    { header: "Lượt thích", width: 16, numFmt: "#,##0", value: (k) => Number(k.likes) },
    { header: "Video", width: 10, numFmt: "#,##0", value: (k) => k.videos },
    { header: "Hạng", width: 12, value: (k) => tierOf(k.followers).label },
    { header: "Phân loại", width: 18, value: (k) => k.category?.name },
    { header: "Đánh giá của shop", width: 18, value: (k) => k.level?.name },
    { header: "Trạng thái", width: 16, value: (k) => kocStatus[k.status]?.label },
    { header: "SĐT", width: 14, value: (k) => k.phone },
    { header: "Email", width: 24, value: (k) => k.email },
    { header: "Zalo", width: 14, value: (k) => k.zalo },
    { header: "Địa chỉ nhận mẫu", width: 36, value: (k) => k.address },
    { header: "Sinh nhật", width: 12, numFmt: DATE_FMT, value: (k) => k.birthday },
    { header: "Chiến dịch", width: 36, value: (k) => k.memberships.map((m) => m.campaign.name).join(", ") },
    { header: "Tổng GMV", width: 16, numFmt: MONEY_FMT, value: (k) => k.memberships.reduce((s, m) => s + m.gmv, 0) },
    { header: "Tổng chi phí", width: 16, numFmt: MONEY_FMT, value: (k) => k.memberships.reduce((s, m) => s + memberCost(m.campaign, m).total, 0) },
    { header: "Phụ trách", width: 18, value: (k) => k.owner?.name },
    { header: "Ghi chú", width: 36, value: (k) => k.notes },
  ], kocs);

  return excelResponse(buffer, "koc");
}
