import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatCompact, formatDate, formatNumber, formatVnd } from "@/lib/format";
import { campaignStatus, campaignTypes, memberStatus, tierOf } from "@/lib/labels";
import { EmptyState, KocAvatar, LabelBadge, SectionTitle, Stat, StatStrip, Table, Td, Th, buttonClass } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { addMembers, deleteCampaign, updateCampaign } from "../../actions";
import { CampaignFields } from "../campaign-fields";
import { MemberEditor } from "../../member-editor";
import { MemberStatusSelect } from "./status-select";
import { KocChecklist } from "./koc-checklist";
import { MemberBulk } from "./member-bulk";
import { SENT_STATUSES, campaignEconomics, formatRoi, memberCost, sampleValueOf } from "@/lib/campaign-economics";
import { getSampleCatalog } from "@/lib/sample-catalog";
import { SampleCatalogProvider, SamplePicker } from "@/components/client/sample-picker";
import { SelectAllCheckbox } from "@/components/client/bulk-select";
import { kocSubtitle } from "@/lib/platforms";
import { TiktokReportDialog } from "@/components/client/tiktok-report-dialog";
import { ReportNote } from "../report-note";

export async function generateMetadata({ params }: PageProps<"/koc/campaigns/[id]">): Promise<Metadata> {
  const c = await db.kocCampaign.findUnique({ where: { id: Number((await params).id) }, select: { name: true } });
  return { title: c?.name ?? "Chiến dịch" };
}

export default async function CampaignDetailPage({ params }: PageProps<"/koc/campaigns/[id]">) {
  await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const campaign = await db.kocCampaign.findUnique({
    where: { id },
    include: {
      members: {
        include: {
          koc: { select: { id: true, nickname: true, channelId: true, platform: true, avatarPath: true, followers: true, phone: true, address: true } },
          samples: { orderBy: { id: "asc" } },
        },
        orderBy: { createdAt: "asc" },
      },
      tiktokProducts: { include: { product: { select: { id: true, name: true } } } },
    },
  });
  if (!campaign) notFound();

  const [candidates, catalog, lastReport, sampleCatalog] = await Promise.all([
    db.koc.findMany({
      where: { memberships: { none: { campaignId: id } }, status: { not: "PAUSED" } },
      select: { id: true, nickname: true, channelId: true, platform: true, avatarPath: true, followers: true },
      orderBy: { followers: "desc" },
    }),
    db.tiktokProduct.findMany({ select: { id: true, name: true }, orderBy: { updatedAt: "desc" } }),
    db.tiktokReportImport.findFirst({ orderBy: { createdAt: "desc" } }),
    getSampleCatalog(),
  ]);

  const m = campaign.members;
  const active = m.filter((x) => x.status !== "CANCELLED");
  const gmv = m.reduce((s, x) => s + x.gmv, 0);
  const orders = m.reduce((s, x) => s + x.ordersCount, 0);
  const sent = m.filter((x) => SENT_STATUSES.includes(x.status)).length;
  const posted = m.filter((x) => ["CONTENT_POSTED", "DONE"].includes(x.status)).length;
  const withCart = m.filter((x) => x.videoCount > 0).length;
  const selling = m.filter((x) => x.ordersCount > 0).length;
  const eco = campaignEconomics(campaign, {
    members: active,
    gmv,
    orders,
    otherCost: m.reduce((s, x) => s + x.cost, 0),
  });
  const waiting = m.filter((x) => x.sampleSentAt && x.videoCount === 0 && x.status !== "CANCELLED" && x.koc.platform === "TIKTOK").length;
  const selectedProducts = campaign.tiktokProducts.map((p) => p.product);

  return (
    <SampleCatalogProvider items={sampleCatalog}>
      <Link href="/koc/campaigns" className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Chiến dịch KOC
      </Link>

      <header className="mb-10 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-h2 font-[650]">{campaign.name}</h1>
            <LabelBadge map={campaignStatus} value={campaign.status} />
          </div>
          <p className="mt-2 text-base font-light text-muted">
            {campaignTypes[campaign.type] ?? campaign.type} · {formatDate(campaign.startDate)} – {campaign.endDate ? formatDate(campaign.endDate) : "chưa đặt ngày kết thúc"}
            {campaign.commissionRate ? ` · hoa hồng ${campaign.commissionRate}%` : ""}
          </p>
          {campaign.products ? <p className="mt-3 text-sm"><span className="text-muted">Sản phẩm: </span>{campaign.products}</p> : null}
          <p className="mt-2 max-w-[80ch] text-sm">
            <span className="text-muted">Đối chiếu video gắn giỏ: </span>
            {selectedProducts.length ? (
              <>
                {selectedProducts.slice(0, 2).map((p, i) => (
                  <span key={p.id} title={`${p.name} · ID ${p.id}`}>
                    {i ? " · " : ""}
                    {p.name.length > 50 ? `${p.name.slice(0, 50)}…` : p.name}
                  </span>
                ))}
                {selectedProducts.length > 2 ? (
                  <span className="text-muted" title={selectedProducts.slice(2).map((p) => p.name).join("\n")}>
                    {" "}+{selectedProducts.length - 2} sản phẩm
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-warning">chưa chọn sản phẩm TikTok, đang tính mọi video gắn giỏ sau ngày gửi mẫu</span>
            )}
          </p>
          {campaign.description ? <p className="mt-2 max-w-[70ch] text-sm whitespace-pre-line text-ink-soft">{campaign.description}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <TiktokReportDialog />
          <a href={`/api/export/campaign/${campaign.id}`} className={buttonClass("outline")}>
            <Download /> Xuất Excel
          </a>
          <ModalForm title="Sửa chiến dịch" trigger={<><Pencil /> Sửa</>} triggerVariant="outline" action={updateCampaign.bind(null, campaign.id)} width={620}>
            <CampaignFields campaign={campaign} catalog={catalog} selected={selectedProducts.map((p) => p.id)} />
          </ModalForm>
          <ConfirmButton action={deleteCampaign.bind(null, campaign.id)} message="Xóa chiến dịch này và toàn bộ tiến độ KOC trong đó?" size="md" label="Xóa chiến dịch">
            <Trash2 />
          </ConfirmButton>
        </div>
      </header>

      <div className="flex flex-col [&>*+*]:border-t-0">
        <StatStrip>
          <Stat
            label="Ngân sách"
            value={eco.budget ? formatVnd(eco.budget) : "—"}
            note={
              eco.assigned === 0
                ? "Gán sản phẩm mẫu cho KOC để tính ngân sách"
                : eco.assigned < eco.members
                  ? `${eco.assigned}/${eco.members} KOC đã gán sản phẩm, còn ${eco.members - eco.assigned} KOC chưa tính`
                  : `Giá trị mẫu + ship của ${eco.members} KOC`
            }
            noteTone={eco.assigned < eco.members ? "danger" : undefined}
          />
          <Stat label="Doanh thu KOC mang về" value={formatVnd(gmv)} note={`${formatNumber(orders)} đơn · ${selling} KOC có đơn`} />
          <Stat
            label="Tổng chi phí"
            value={formatVnd(eco.totalCost)}
            note={
              eco.sentUnassigned
                ? `${eco.sentUnassigned} KOC đã gửi mẫu chưa gán sản phẩm, chưa tính tiền mẫu`
                : `Mẫu ${formatCompact(eco.sampleCost)} · hoa hồng ${formatCompact(eco.commission)} · khác ${formatCompact(eco.totalCost - eco.sampleCost - eco.commission)}`
            }
            noteTone={eco.sentUnassigned ? "danger" : undefined}
          />
          <Stat
            label="ROI"
            value={formatRoi(eco.roi)}
            note={eco.totalCost > 0 ? `${eco.profit >= 0 ? "Lãi" : "Lỗ"} ${formatVnd(Math.abs(eco.profit))}` : "Chưa có chi phí"}
            noteTone={eco.totalCost > 0 ? (eco.profit >= 0 ? "success" : "danger") : "muted"}
          />
        </StatStrip>
        <StatStrip>
          <Stat label="Đã gửi mẫu" value={`${sent}/${active.length}`} note={`${posted} KOC đã lên video`} />
          <Stat
            label="KOC gắn giỏ"
            value={`${withCart}/${sent}`}
            note={lastReport ? (waiting ? `${waiting} KOC đã nhận mẫu chưa gắn giỏ` : "KOC nhận mẫu đều đã gắn giỏ") : "Chưa nhập báo cáo TikTok"}
          />
          <Stat label="Chi phí mỗi đơn" value={eco.costPerOrder === null ? "—" : formatVnd(eco.costPerOrder)} note="Tổng chi phí ÷ số đơn" />
          <Stat
            label="Doanh thu / KOC đã gửi"
            value={eco.gmvPerSent === null ? "—" : formatVnd(eco.gmvPerSent)}
            note={eco.budget ? `Đã chi mẫu ${formatCompact(eco.sampleCost)}/${formatCompact(eco.budget)} ngân sách` : undefined}
          />
        </StatStrip>
      </div>

      <section className="mt-12">
        <SectionTitle
          title="KOC trong chiến dịch."
          action={
            candidates.length > 0 ? (
              <ModalForm
                title="Thêm KOC vào chiến dịch"
                description="Chọn những KOC sẽ nhận hàng mẫu / tham gia."
                trigger={<><Plus /> Thêm KOC</>}
                triggerSize="sm"
                action={addMembers.bind(null, campaign.id)}
                submitLabel="Thêm vào chiến dịch"
                width={660}
              >
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Sản phẩm mẫu gửi <span className="font-normal text-muted">(không bắt buộc)</span></legend>
                  <SamplePicker />
                </fieldset>
                <KocChecklist
                  kocs={candidates.map((k) => ({
                    id: k.id,
                    nickname: k.nickname,
                    avatar: k.avatarPath ? `/api/avatar/${k.id}` : null,
                    subtitle: kocSubtitle(k),
                    meta: `${formatCompact(k.followers)} · ${tierOf(k.followers).label}`,
                  }))}
                />
              </ModalForm>
            ) : (
              <Link href="/koc?add=1" className={buttonClass("soft", "sm")}>Thêm KOC mới</Link>
            )
          }
        />

        {m.length === 0 ? (
          <EmptyState title="Chưa có KOC nào trong chiến dịch.">Bấm “Thêm KOC” để chọn từ danh sách KOC.</EmptyState>
        ) : (
          <MemberBulk campaignId={campaign.id}>
            <Table>
              <thead>
                <tr>
                  <Th className="w-10"><SelectAllCheckbox label="Chọn tất cả KOC trong chiến dịch" /></Th>
                  <Th>KOC</Th>
                  <Th>Tiến độ</Th>
                  <Th>Hàng mẫu & vận đơn</Th>
                  <Th>Video</Th>
                  <Th align="right">GMV</Th>
                  <Th align="right">Chi phí · ROI</Th>
                  <Th><span className="sr-only">Thao tác</span></Th>
                </tr>
              </thead>
              <tbody>
                {m.map((x) => (
                  <tr key={x.id}>
                    <Td>
                      <input type="checkbox" name="memberIds" value={x.id} aria-label={`Chọn ${x.koc.nickname}`} className="size-4 accent-ink" />
                    </Td>
                    <Td>
                      <Link href={`/koc/${x.koc.id}`} className="flex items-center gap-3">
                        <KocAvatar src={x.koc.avatarPath ? `/api/avatar/${x.koc.id}` : null} name={x.koc.nickname} size={36} />
                        <span className="min-w-0">
                          <span className="block max-w-[200px] truncate font-semibold hover:underline">{x.koc.nickname}</span>
                          <span className="block text-xs text-muted">{kocSubtitle(x.koc)} · {formatCompact(x.koc.followers)}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td><MemberStatusSelect id={x.id} value={x.status} /></Td>
                    <Td>
                      <span className="line-clamp-2 block max-w-[280px]" title={x.sampleProduct ?? undefined}>{x.sampleProduct ?? "—"}</span>
                      {sampleValueOf(x) !== null ? <span className="block text-xs text-muted">Giá trị {formatVnd(sampleValueOf(x))}</span> : null}
                      <span className="text-xs text-muted">
                        {x.sampleSentAt ? `Gửi ${formatDate(x.sampleSentAt)}` : "Chưa gửi"}
                        {x.trackingCode ? ` · ${x.trackingCode}` : ""}
                      </span>
                    </Td>
                    <Td>
                      {x.videoCount > 0 ? (
                        <span className="block font-semibold text-success">Đã gắn giỏ</span>
                      ) : lastReport && x.sampleSentAt && x.koc.platform === "TIKTOK" && x.status !== "CANCELLED" ? (
                        <span className="block font-semibold text-warning">Chưa gắn giỏ</span>
                      ) : null}
                      {x.videoCount > 0 ? (
                        <span className="block text-xs text-muted">
                          {formatNumber(x.videoCount)} video · {formatCompact(x.views)} lượt xem
                        </span>
                      ) : null}
                      {x.videoUrl ? (
                        <a href={x.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                          Xem <ExternalLink className="size-3.5" />
                        </a>
                      ) : x.videoCount === 0 && !(lastReport && x.sampleSentAt) ? (
                        <span className="text-faint">—</span>
                      ) : null}
                    </Td>
                    <Td align="right">
                      <span className="font-semibold">{formatVnd(x.gmv)}</span>
                      <span className="block text-xs text-muted">
                        {formatNumber(x.ordersCount)} đơn{x.syncedAt ? " · TikTok" : ""}
                      </span>
                    </Td>
                    <Td align="right">
                      {(() => {
                        const c = memberCost(campaign, x);
                        return (
                          <>
                            <span
                              className="font-semibold"
                              title={`Mẫu + ship ${formatVnd(c.sample)}\nHoa hồng ${formatVnd(c.commission)}\nKhác ${formatVnd(c.other)}`}
                            >
                              {formatVnd(c.total)}
                            </span>
                            <span className="block text-xs text-muted">
                              {c.total > 0 && x.gmv > 0 ? `ROI ${formatRoi(x.gmv / c.total)}` : c.total > 0 ? "chưa có doanh thu" : "—"}
                            </span>
                          </>
                        );
                      })()}
                    </Td>
                    <Td align="right"><MemberEditor member={x} title={`Tiến độ · ${x.koc.nickname}`} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </MemberBulk>
        )}
        <p className="mt-3 text-xs text-muted">
          Đổi tiến độ ngay trong bảng, hoặc tích nhiều KOC để đổi hàng loạt. {memberStatus.SAMPLE_SENT.label} sẽ tự ghi ngày gửi nếu chưa có.
          GMV và số đơn có nhãn “TikTok” được tính tự động từ báo cáo video, cộng dồn các kỳ đã nhập.
        </p>
        <div className="mt-2">
          <ReportNote report={lastReport} />
        </div>
      </section>
    </SampleCatalogProvider>
  );
}
