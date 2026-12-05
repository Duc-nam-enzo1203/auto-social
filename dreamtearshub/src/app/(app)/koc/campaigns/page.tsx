import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatCompact, formatDate, formatNumber, formatVnd } from "@/lib/format";
import { SENT_STATUSES, campaignEconomics, formatRoi } from "@/lib/campaign-economics";
import { campaignStatus, campaignTypes } from "@/lib/labels";
import { EmptyState, LabelBadge, PageHeader, Table, Td, Th } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { createCampaign } from "../actions";
import { CampaignFields } from "./campaign-fields";
import { ReportNote } from "./report-note";
import { TiktokReportDialog } from "@/components/client/tiktok-report-dialog";

export const metadata: Metadata = { title: "Chiến dịch KOC" };

export default async function CampaignsPage() {
  await requireUser();
  const [campaigns, stats, catalog, lastReport, members] = await Promise.all([
    db.kocCampaign.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], include: { _count: { select: { members: true } } } }),
    db.kocCampaignMember.groupBy({ by: ["campaignId", "status"], _count: { _all: true }, _sum: { gmv: true, cost: true, ordersCount: true } }),
    db.tiktokProduct.findMany({ select: { id: true, name: true }, orderBy: { updatedAt: "desc" } }),
    db.tiktokReportImport.findFirst({ orderBy: { createdAt: "desc" } }),
    db.kocCampaignMember.findMany({
      where: { status: { not: "CANCELLED" } },
      select: { campaignId: true, status: true, samples: { select: { quantity: true, unitValue: true } } },
    }),
  ]);

  const summary = (id: number) => {
    const rows = stats.filter((s) => s.campaignId === id);
    const count = (...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).reduce((s, r) => s + r._count._all, 0);
    const gmv = rows.reduce((s, r) => s + (r._sum.gmv ?? 0), 0);
    const orders = rows.reduce((s, r) => s + (r._sum.ordersCount ?? 0), 0);
    const sent = count(...SENT_STATUSES);
    const campaign = campaigns.find((c) => c.id === id)!;
    const eco = campaignEconomics(campaign, {
      members: members.filter((m) => m.campaignId === id),
      gmv,
      orders,
      otherCost: rows.reduce((s, r) => s + (r._sum.cost ?? 0), 0),
    });
    return { sent, posted: count("CONTENT_POSTED", "DONE"), gmv, orders, eco };
  };

  return (
    <>
      <PageHeader
        title="Chiến dịch KOC."
        description="Chiến dịch gửi hàng mẫu, affiliate hay booking. Gắn KOC vào chiến dịch và theo dõi từ lúc mời đến khi lên video."
        actions={
          <>
            <TiktokReportDialog />
            <ModalForm title="Tạo chiến dịch" trigger={<><Plus /> Tạo chiến dịch</>} action={createCampaign} submitLabel="Tạo chiến dịch" width={620}>
              <CampaignFields catalog={catalog} />
            </ModalForm>
          </>
        }
      >
        <ReportNote report={lastReport} />
      </PageHeader>

      {campaigns.length === 0 ? (
        <EmptyState title="Chưa có chiến dịch nào.">Tạo chiến dịch gửi hàng mẫu đầu tiên, sau đó thêm KOC vào.</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Chiến dịch</Th>
              <Th>Thời gian</Th>
              <Th align="right">KOC</Th>
              <Th align="right">Đã gửi mẫu</Th>
              <Th align="right">Đã lên video</Th>
              <Th align="right">Ngân sách</Th>
              <Th align="right">Doanh thu</Th>
              <Th align="right">Chi phí</Th>
              <Th align="right">ROI</Th>
            </tr>
          </thead>
          <tbody>
            {campaigns.map((c) => {
              const s = summary(c.id);
              return (
                <tr key={c.id} className="group hover:bg-canvas-soft/60">
                  <Td>
                    <Link href={`/koc/campaigns/${c.id}`} className="font-semibold group-hover:underline">{c.name}</Link>
                    <div className="mt-1 flex items-center gap-2">
                      <LabelBadge map={campaignStatus} value={c.status} />
                      <span className="text-xs text-muted">{campaignTypes[c.type] ?? c.type}</span>
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap text-muted">
                    {formatDate(c.startDate)} – {c.endDate ? formatDate(c.endDate) : "…"}
                  </Td>
                  <Td align="right" className="font-semibold">{formatNumber(c._count.members)}</Td>
                  <Td align="right">{formatNumber(s.sent)}</Td>
                  <Td align="right">{formatNumber(s.posted)}</Td>
                  <Td align="right" className="text-muted">{s.eco.budget ? formatVnd(s.eco.budget) : "—"}</Td>
                  <Td align="right">
                    <span className="font-semibold">{formatVnd(s.gmv)}</span>
                    <span className="block text-xs text-muted">{formatNumber(s.orders)} đơn</span>
                  </Td>
                  <Td align="right">{formatVnd(s.eco.totalCost)}</Td>
                  <Td align="right">
                    <span className="font-semibold">{formatRoi(s.eco.roi)}</span>
                    {s.eco.totalCost > 0 ? (
                      <span className={`block text-xs ${s.eco.profit >= 0 ? "text-success" : "text-danger"}`}>
                        {s.eco.profit >= 0 ? "Lãi" : "Lỗ"} {formatCompact(Math.abs(s.eco.profit))}
                      </span>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
