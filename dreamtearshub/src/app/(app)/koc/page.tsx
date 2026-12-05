import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Download } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatCompact, formatNumber } from "@/lib/format";
import { kocStatus, tierOf, tiers } from "@/lib/labels";
import { PAGE_SIZE, kocWhere, pageParam, param, toQueryString } from "@/lib/queries";
import { Badge, EmptyState, KocAvatar, LabelBadge, PageHeader, Pagination, Table, Td, Th, buttonClass } from "@/components/ui";
import { FilterForm, FilterSelect } from "@/components/client/filter-form";
import { getTaxonomies } from "@/lib/taxonomy-data";
import { toneOf } from "@/lib/taxonomy";
import { PLATFORMS, PLATFORM_KEYS, kocSubtitle } from "@/lib/platforms";
import { ImportDialog } from "@/components/client/import-dialog";
import { importData } from "../import-actions";
import { AddKocDialog } from "./add-koc-dialog";
import { KocBulkForm } from "./bulk-actions";
import { SelectAllCheckbox } from "@/components/client/bulk-select";
import { isAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Danh sách KOC" };

export default async function KocListPage({ searchParams }: PageProps<"/koc">) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = pageParam(sp);
  const where = kocWhere(sp);
  const sort = param(sp, "sort");
  const orderBy =
    sort === "followers" ? { followers: "desc" as const } : sort === "name" ? { nickname: "asc" as const } : { createdAt: "desc" as const };

  const [kocs, total, { categories, levels }, users, campaigns] = await Promise.all([
    db.koc.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        category: { select: { name: true } },
        level: { select: { name: true, tone: true } },
        owner: { select: { name: true } },
        memberships: {
          where: { campaign: { status: { not: "ENDED" } } },
          select: { campaign: { select: { id: true, name: true } } },
          take: 2,
        },
        _count: { select: { memberships: true } },
      },
    }),
    db.koc.count({ where }),
    getTaxonomies(),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.kocCampaign.findMany({ where: { status: { not: "ENDED" } }, select: { id: true, name: true }, orderBy: { createdAt: "desc" } }),
  ]);

  const qs = toQueryString(sp, { page: undefined, add: undefined });

  return (
    <>
      <PageHeader
        title="KOC."
        description="Thêm KOC từ TikTok, YouTube, Instagram, Facebook… phân loại, gắn chiến dịch và theo dõi hiệu quả."
        actions={
          <>
            <a href={`/api/export/kocs${qs}`} className={buttonClass("outline")}>
              <Download /> Xuất Excel
            </a>
            <ImportDialog title="Nhập KOC từ Excel" action={importData.bind(null, "kocs")} templateHref="/api/import-template/kocs" />
            <AddKocDialog
              categories={categories}
              levels={levels}
              users={users}
              campaigns={campaigns}
              currentUserId={user.id}
              defaultOpen={param(sp, "add") === "1"}
            />
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <FilterForm searchPlaceholder="Tìm tên, @kênh, SĐT" q={param(sp, "q")}>
          <FilterSelect name="platform" label="Nền tảng" value={param(sp, "platform")} options={PLATFORM_KEYS.map((k) => ({ value: k, label: PLATFORMS[k].label }))} />
          <FilterSelect name="category" label="Phân loại" value={param(sp, "category")} options={categories.map((c) => ({ value: String(c.id), label: c.name }))} />
          <FilterSelect name="level" label="Đánh giá" value={param(sp, "level")} options={levels.map((l) => ({ value: String(l.id), label: l.name }))} />
          <FilterSelect name="tier" label="Quy mô" value={param(sp, "tier")} options={tiers.map((t) => ({ value: t.key, label: t.label }))} />
          <FilterSelect name="status" label="Trạng thái" value={param(sp, "status")} options={Object.entries(kocStatus).map(([value, v]) => ({ value, label: v.label }))} />
          <FilterSelect name="campaign" label="Chiến dịch" value={param(sp, "campaign")} options={campaigns.map((c) => ({ value: String(c.id), label: c.name }))} />
          <FilterSelect
            name="sort"
            label="Mới thêm"
            value={sort}
            options={[
              { value: "followers", label: "Nhiều follower" },
              { value: "name", label: "Tên A–Z" },
            ]}
          />
        </FilterForm>
      </div>

      {kocs.length === 0 ? (
        <EmptyState title={total === 0 && !qs ? "Chưa có KOC nào." : "Không có KOC khớp bộ lọc."}>
          Bấm “Thêm KOC”, chọn nền tảng và dán ID hoặc link kênh, app sẽ tự điền thông tin nếu nền tảng công khai.
        </EmptyState>
      ) : (
        <KocBulkForm
          campaigns={campaigns}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          levels={levels.map((l) => ({ id: l.id, name: l.name }))}
          users={isAdmin(user) ? users : null}
        >
          <Table>
            <thead>
              <tr>
                <Th className="w-10"><SelectAllCheckbox /></Th>
                <Th>KOC</Th>
                <Th>Phân loại</Th>
                <Th>Đánh giá</Th>
                <Th align="right">Follower</Th>
                <Th align="right">Lượt thích</Th>
                <Th align="right">Video</Th>
                <Th>Trạng thái</Th>
                <Th>Chiến dịch</Th>
                <Th>Phụ trách</Th>
              </tr>
            </thead>
            <tbody>
              {kocs.map((koc) => (
                <tr key={koc.id} className="group hover:bg-canvas-soft/60">
                  <Td>
                    <input type="checkbox" name="ids" value={koc.id} aria-label={`Chọn ${koc.nickname}`} className="size-4 accent-ink" />
                  </Td>
                  <Td>
                    <Link href={`/koc/${koc.id}`} className="flex items-center gap-3">
                      <KocAvatar src={koc.avatarPath ? `/api/avatar/${koc.id}` : null} name={koc.nickname} size={40} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1 font-semibold group-hover:underline">
                          <span className="max-w-[220px] truncate">{koc.nickname}</span>
                          {koc.verified ? <BadgeCheck className="size-3.5 shrink-0 text-accent" aria-label="Đã xác minh" /> : null}
                        </span>
                        <span className="block text-[13px] text-muted">{kocSubtitle(koc)}</span>
                      </span>
                    </Link>
                  </Td>
                  <Td>
                    <span className="block">{koc.category?.name ?? <span className="text-faint">—</span>}</span>
                    <span className="text-xs text-muted">{tierOf(koc.followers).label}</span>
                  </Td>
                  <Td>{koc.level ? <Badge tone={toneOf(koc.level.tone)}>{koc.level.name}</Badge> : <span className="text-faint">—</span>}</Td>
                  <Td align="right" className="font-semibold" >
                    <span title={formatNumber(koc.followers)}>{formatCompact(koc.followers)}</span>
                  </Td>
                  <Td align="right">{formatCompact(koc.likes)}</Td>
                  <Td align="right">{formatNumber(koc.videos)}</Td>
                  <Td><LabelBadge map={kocStatus} value={koc.status} /></Td>
                  <Td>
                    {koc.memberships.length === 0 ? (
                      <span className="text-faint">—</span>
                    ) : (
                      <div className="flex max-w-[240px] flex-col gap-0.5">
                        {koc.memberships.map((m) => (
                          <Link key={m.campaign.id} href={`/koc/campaigns/${m.campaign.id}`} className="truncate text-[13px] hover:underline">
                            {m.campaign.name}
                          </Link>
                        ))}
                        {koc._count.memberships > koc.memberships.length ? (
                          <span className="text-xs text-muted">+{koc._count.memberships - koc.memberships.length} chiến dịch khác</span>
                        ) : null}
                      </div>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-muted">{koc.owner?.name ?? "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted">Tích chọn KOC để so sánh, sửa hoặc xóa hàng loạt (trong trang đang xem).</span>
            <Badge className="ml-auto">{formatNumber(total)} KOC</Badge>
          </div>
        </KocBulkForm>
      )}

      <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/koc${toQueryString(sp, { page: p })}`} />
    </>
  );
}
