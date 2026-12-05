import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { notFound, unauthorized } from "@/lib/api";
import { DATE_FMT, MONEY_FMT, buildWorkbook, excelResponse } from "@/lib/excel";
import { memberStatus } from "@/lib/labels";
import { memberCost } from "@/lib/campaign-economics";
import { kocProfileUrl, kocSubtitle } from "@/lib/platforms";

export async function GET(_request: Request, ctx: RouteContext<"/api/export/campaign/[id]">) {
  if (!(await getCurrentUser())) return unauthorized();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return notFound();

  const campaign = await db.kocCampaign.findUnique({
    where: { id },
    include: {
      members: {
        orderBy: { gmv: "desc" },
        include: {
          koc: { select: { channelId: true, platform: true, profileUrl: true, nickname: true, followers: true, phone: true, zalo: true, address: true } },
          samples: { select: { quantity: true, unitValue: true } },
        },
      },
    },
  });
  if (!campaign) return notFound();

  const buffer = await buildWorkbook("KOC trong chiến dịch", [
    { header: "Kênh", width: 28, value: (m) => kocSubtitle(m.koc) },
    { header: "Link kênh", width: 36, value: (m) => kocProfileUrl(m.koc) },
    { header: "Tên hiển thị", width: 26, value: (m) => m.koc.nickname },
    { header: "Follower", width: 12, numFmt: "#,##0", value: (m) => m.koc.followers },
    { header: "Trạng thái", width: 16, value: (m) => memberStatus[m.status]?.label },
    { header: "Sản phẩm mẫu", width: 28, value: (m) => m.sampleProduct },
    { header: "Ngày gửi mẫu", width: 14, numFmt: DATE_FMT, value: (m) => m.sampleSentAt },
    { header: "Mã vận đơn", width: 18, value: (m) => m.trackingCode },
    { header: "Link video", width: 40, value: (m) => m.videoUrl },
    { header: "Số đơn", width: 10, value: (m) => m.ordersCount },
    { header: "GMV", width: 16, numFmt: MONEY_FMT, value: (m) => m.gmv },
    { header: "Mẫu + ship", width: 14, numFmt: MONEY_FMT, value: (m) => memberCost(campaign, m).sample },
    { header: "Hoa hồng", width: 14, numFmt: MONEY_FMT, value: (m) => memberCost(campaign, m).commission },
    { header: "Chi phí khác", width: 14, numFmt: MONEY_FMT, value: (m) => m.cost },
    { header: "Tổng chi phí", width: 16, numFmt: MONEY_FMT, value: (m) => memberCost(campaign, m).total },
    {
      header: "ROI",
      width: 10,
      numFmt: "0.00",
      value: (m) => {
        const total = memberCost(campaign, m).total;
        return total > 0 ? m.gmv / total : null;
      },
    },
    { header: "SĐT", width: 14, value: (m) => m.koc.phone },
    { header: "Zalo", width: 14, value: (m) => m.koc.zalo },
    { header: "Địa chỉ nhận mẫu", width: 36, value: (m) => m.koc.address },
    { header: "Ghi chú", width: 30, value: (m) => m.note },
  ], campaign.members);

  const slug = campaign.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
  return excelResponse(buffer, `chien-dich-${slug || campaign.id}`);
}
