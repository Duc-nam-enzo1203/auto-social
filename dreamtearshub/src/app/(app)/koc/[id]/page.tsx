import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, ExternalLink, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatCompact, formatDate, formatDateTime, formatNumber, formatVnd, toDateInput } from "@/lib/format";
import { campaignStatus, kocStatus, memberStatus, tierOf } from "@/lib/labels";
import { formatRoi, memberCost } from "@/lib/campaign-economics";
import { getSampleCatalog } from "@/lib/sample-catalog";
import { SampleCatalogProvider } from "@/components/client/sample-picker";
import { Badge, Field, KocAvatar, LabelBadge, SectionTitle, Stat, StatStrip, Table, Td, Th, buttonClass } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { TaxonomySelect } from "@/components/client/taxonomy";
import { getTaxonomies } from "@/lib/taxonomy-data";
import { toneOf } from "@/lib/taxonomy";
import { PLATFORMS, kocProfileUrl, kocSubtitle, platformOf } from "@/lib/platforms";
import { addKocToCampaign, deleteKoc, refreshKoc, updateKoc } from "../actions";
import { MemberEditor } from "../member-editor";

export async function generateMetadata({ params }: PageProps<"/koc/[id]">): Promise<Metadata> {
  const koc = await db.koc.findUnique({ where: { id: Number((await params).id) }, select: { nickname: true } });
  return { title: koc?.nickname ?? "KOC" };
}

export default async function KocDetailPage({ params }: PageProps<"/koc/[id]">) {
  await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [koc, taxonomies, users, campaigns, orderStats, sampleCatalog] = await Promise.all([
    db.koc.findUnique({
      where: { id },
      include: {
        category: true,
        level: true,
        owner: { select: { name: true } },
        memberships: { include: { campaign: true, samples: { orderBy: { id: "asc" } } }, orderBy: { createdAt: "desc" } },
      },
    }),
    getTaxonomies(),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.kocCampaign.findMany({ where: { status: { not: "ENDED" } }, select: { id: true, name: true }, orderBy: { createdAt: "desc" } }),
    db.order.aggregate({ where: { kocId: id, status: { notIn: ["CANCELLED", "RETURNED"] } }, _sum: { total: true }, _count: true }),
    getSampleCatalog(),
  ]);
  if (!koc) notFound();

  const platformLabel = PLATFORMS[platformOf(koc.platform)].label;
  const profileUrl = kocProfileUrl(koc);
  const gmv = koc.memberships.reduce((s, m) => s + m.gmv, 0);
  const cost = koc.memberships.reduce((s, m) => s + memberCost(m.campaign, m).total, 0);
  const likesPerVideo = koc.videos > 0 ? Number(koc.likes) / koc.videos : 0;
  const availableCampaigns = campaigns.filter((c) => !koc.memberships.some((m) => m.campaignId === c.id));

  return (
    <SampleCatalogProvider items={sampleCatalog}>
      <Link href="/koc" className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Danh sách KOC
      </Link>

      <header className="mb-10 flex flex-wrap items-start gap-6">
        <KocAvatar src={koc.avatarPath ? `/api/avatar/${koc.id}` : null} name={koc.nickname} size={96} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-h2 font-[650]">{koc.nickname}</h1>
            {koc.verified ? <BadgeCheck className="size-6 text-accent" aria-label="Đã xác minh" /> : null}
            <LabelBadge map={kocStatus} value={koc.status} />
            {koc.level ? <Badge tone={toneOf(koc.level.tone)}>{koc.level.name}</Badge> : null}
          </div>
          {profileUrl ? (
            <a href={profileUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-base text-muted hover:text-ink">
              {kocSubtitle(koc)} <ExternalLink className="size-3.5" />
            </a>
          ) : (
            <p className="mt-1 text-base text-muted">{kocSubtitle(koc)}</p>
          )}
          {koc.bio ? <p className="mt-3 max-w-[64ch] line-clamp-4 text-sm whitespace-pre-line text-ink-soft" title={koc.bio}>{koc.bio}</p> : null}
          <p className="mt-3 text-xs text-faint">
            {koc.lastSyncedAt ? `Cập nhật từ ${platformLabel} lúc ${formatDateTime(koc.lastSyncedAt)}` : "Nhập thủ công"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {profileUrl ? (
            <ConfirmButton action={refreshKoc.bind(null, koc.id)} message={`Lấy lại thông tin mới nhất từ ${platformLabel}?`} variant="outline" size="md">
              <RefreshCw /> Cập nhật từ {platformLabel}
            </ConfirmButton>
          ) : null}
          <ModalForm title="Sửa thông tin KOC" trigger={<><Pencil /> Sửa</>} triggerVariant="outline" action={updateKoc.bind(null, koc.id)} width={640}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tên hiển thị" required>
                <input name="nickname" defaultValue={koc.nickname} required className="field" />
              </Field>
              <Field label={`Link trang ${platformLabel}`} hint={`${kocSubtitle(koc)}`}>
                <input name="profileUrl" type="url" defaultValue={koc.profileUrl ?? ""} placeholder={kocProfileUrl({ ...koc, profileUrl: null }) ?? "https://…"} className="field" />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label={koc.platform === "YOUTUBE" ? "Người đăng ký" : "Follower"}>
                <input name="followers" defaultValue={koc.followers} inputMode="numeric" className="field num" />
              </Field>
              <Field label="Lượt thích">
                <input name="likes" defaultValue={String(koc.likes)} inputMode="numeric" className="field num" />
              </Field>
              <Field label="Số video">
                <input name="videos" defaultValue={koc.videos} inputMode="numeric" className="field num" />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TaxonomySelect kind="category" name="categoryId" label="Phân loại" items={taxonomies.categories} defaultValue={koc.categoryId} />
              <TaxonomySelect kind="level" name="levelId" label="Đánh giá của shop" items={taxonomies.levels} defaultValue={koc.levelId} />
              <Field label="Trạng thái">
                <select name="status" defaultValue={koc.status} className="field">
                  {Object.entries(kocStatus).map(([value, v]) => (
                    <option key={value} value={value}>{v.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Người phụ trách">
                <select name="ownerId" defaultValue={koc.ownerId ?? ""} className="field">
                  <option value="">Chưa giao</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Sinh nhật">
                <input name="birthday" type="date" defaultValue={toDateInput(koc.birthday)} className="field" />
              </Field>
              <Field label="Số điện thoại">
                <input name="phone" defaultValue={koc.phone ?? ""} className="field" />
              </Field>
              <Field label="Zalo">
                <input name="zalo" defaultValue={koc.zalo ?? ""} className="field" />
              </Field>
              <Field label="Email">
                <input name="email" type="email" defaultValue={koc.email ?? ""} className="field" />
              </Field>
              <Field label="Địa chỉ nhận hàng mẫu">
                <input name="address" defaultValue={koc.address ?? ""} className="field" />
              </Field>
            </div>
            <Field label="Ghi chú">
              <textarea name="notes" defaultValue={koc.notes ?? ""} rows={3} className="field" />
            </Field>
          </ModalForm>
          <ConfirmButton
            action={deleteKoc.bind(null, koc.id)}
            message={`Xóa KOC ${koc.nickname}? Lịch sử chiến dịch của KOC này cũng bị xóa.`}
            variant="danger"
            size="md"
            label="Xóa KOC"
          >
            <Trash2 />
          </ConfirmButton>
        </div>
      </header>

      <StatStrip>
        <Stat label="Follower" value={formatNumber(koc.followers)} note={`Quy mô ${tierOf(koc.followers).label}`} />
        <Stat label="Lượt thích" value={formatCompact(koc.likes)} note={`${formatCompact(Math.round(likesPerVideo))} thích / video`} />
        <Stat label="GMV từ chiến dịch" value={formatVnd(gmv)} note={cost > 0 ? `Chi phí ${formatVnd(cost)} · ROI ${formatRoi(gmv / cost)}` : "Chưa ghi nhận chi phí"} />
        <Stat label="Đơn ngoài gắn KOC" value={formatNumber(orderStats._count)} note={formatVnd(orderStats._sum.total ?? 0)} />
      </StatStrip>

      <section className="mt-12 grid gap-12 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <SectionTitle
            title="Chiến dịch tham gia."
            action={
              availableCampaigns.length > 0 ? (
                <ModalForm title="Thêm vào chiến dịch" trigger="Thêm vào chiến dịch" triggerVariant="soft" triggerSize="sm" action={addKocToCampaign.bind(null, koc.id)} submitLabel="Thêm">
                  <Field label="Chiến dịch" required>
                    <select name="campaignId" required className="field" defaultValue="">
                      <option value="" disabled>Chọn chiến dịch</option>
                      {availableCampaigns.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sản phẩm mẫu gửi">
                    <input name="sampleProduct" className="field" />
                  </Field>
                </ModalForm>
              ) : null
            }
          />
          {koc.memberships.length === 0 ? (
            <p className="rounded-sm bg-canvas-soft px-5 py-6 text-sm text-muted">KOC chưa tham gia chiến dịch nào.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Chiến dịch</Th>
                  <Th>Tiến độ</Th>
                  <Th>Hàng mẫu</Th>
                  <Th align="right">GMV</Th>
                  <Th align="right">Chi phí</Th>
                  <Th><span className="sr-only">Thao tác</span></Th>
                </tr>
              </thead>
              <tbody>
                {koc.memberships.map((m) => (
                  <tr key={m.id}>
                    <Td>
                      <Link href={`/koc/campaigns/${m.campaignId}`} className="font-semibold hover:underline">{m.campaign.name}</Link>
                      <div className="mt-1"><LabelBadge map={campaignStatus} value={m.campaign.status} /></div>
                    </Td>
                    <Td><LabelBadge map={memberStatus} value={m.status} /></Td>
                    <Td>
                      <span className="block">{m.sampleProduct ?? "—"}</span>
                      <span className="text-xs text-muted">
                        {m.sampleSentAt ? `Gửi ${formatDate(m.sampleSentAt)}` : "Chưa gửi"}
                        {m.trackingCode ? ` · ${m.trackingCode}` : ""}
                      </span>
                      {m.videoUrl ? (
                        <a href={m.videoUrl} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 text-xs font-semibold hover:underline">
                          Xem video <ExternalLink className="size-3" />
                        </a>
                      ) : null}
                    </Td>
                    <Td align="right">
                      <span className="font-semibold">{formatVnd(m.gmv)}</span>
                      <span className="block text-xs text-muted">{formatNumber(m.ordersCount)} đơn</span>
                    </Td>
                    <Td align="right">{formatVnd(memberCost(m.campaign, m).total)}</Td>
                    <Td align="right"><MemberEditor member={m} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <aside className="min-w-0">
          <SectionTitle title="Thông tin." />
          <dl className="flex flex-col text-sm">
            {[
              ["Phân loại", koc.category?.name],
              ["Đánh giá của shop", koc.level?.name],
              ["Người phụ trách", koc.owner?.name],
              ["Sinh nhật", koc.birthday ? formatDate(koc.birthday) : null],
              ["Số điện thoại", koc.phone],
              ["Zalo", koc.zalo],
              ["Email", koc.email],
              ["Địa chỉ", koc.address],
              ["Khu vực", koc.region],
              ["Đang theo dõi", formatNumber(koc.following)],
              ["Số video", formatNumber(koc.videos)],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-t border-hairline-soft py-2.5 first:border-t-0">
                <dt className="text-muted">{label}</dt>
                <dd className="text-right font-semibold">{value || <span className="font-normal text-faint">—</span>}</dd>
              </div>
            ))}
          </dl>
          {koc.notes ? <p className="mt-4 rounded-sm bg-canvas-soft px-4 py-3 text-sm whitespace-pre-line">{koc.notes}</p> : null}
          <Link href={`/koc/compare?ids=${koc.id}`} className={buttonClass("soft", "sm", "mt-5")}>So sánh với KOC khác</Link>
        </aside>
      </section>
    </SampleCatalogProvider>
  );
}
