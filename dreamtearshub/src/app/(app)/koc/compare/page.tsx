import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatCompact, formatNumber, formatVnd } from "@/lib/format";
import { kocStatus, tierOf } from "@/lib/labels";
import { memberCost } from "@/lib/campaign-economics";
import { toneOf } from "@/lib/taxonomy";
import { kocSubtitle } from "@/lib/platforms";
import { Badge, EmptyState, KocAvatar, LabelBadge, PageHeader, buttonClass } from "@/components/ui";

export const metadata: Metadata = { title: "So sánh KOC" };

const MAX = 4;

export default async function ComparePage({ searchParams }: PageProps<"/koc/compare">) {
  await requireUser();
  const sp = await searchParams;
  const raw = Array.isArray(sp.ids) ? sp.ids : sp.ids ? [sp.ids] : [];
  const ids = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX);

  const [all, kocs] = await Promise.all([
    db.koc.findMany({ select: { id: true, nickname: true, channelId: true, platform: true }, orderBy: { nickname: "asc" } }),
    ids.length
      ? db.koc.findMany({
          where: { id: { in: ids } },
          include: { category: true, level: true, memberships: { include: { campaign: true, samples: { select: { quantity: true, unitValue: true } } } }, orders: { where: { status: { notIn: ["CANCELLED", "RETURNED"] } }, select: { total: true } } },
        })
      : Promise.resolve([]),
  ]);
  const ordered = ids.map((id) => kocs.find((k) => k.id === id)).filter((k): k is (typeof kocs)[number] => Boolean(k));

  const rows = ordered.map((k) => {
    const gmv = k.memberships.reduce((s, m) => s + m.gmv, 0);
    const cost = k.memberships.reduce((s, m) => s + memberCost(m.campaign, m).total, 0);
    const likes = Number(k.likes);
    return {
      koc: k,
      followers: k.followers,
      likes,
      videos: k.videos,
      likesPerVideo: k.videos ? likes / k.videos : 0,
      engagement: k.followers ? likes / k.followers : 0,
      campaigns: k.memberships.length,
      posted: k.memberships.filter((m) => ["CONTENT_POSTED", "DONE"].includes(m.status)).length,
      gmv,
      campaignOrders: k.memberships.reduce((s, m) => s + m.ordersCount, 0),
      cost,
      roi: cost ? gmv / cost : 0,
      externalOrders: k.orders.length,
      externalRevenue: k.orders.reduce((s, o) => s + o.total, 0),
    };
  });

  type Row = (typeof rows)[number];
  const metrics: { label: string; key: keyof Row; format: (v: number) => string; hint?: string }[] = [
    { label: "Follower", key: "followers", format: formatNumber },
    { label: "Tổng lượt thích", key: "likes", format: formatCompact },
    { label: "Số video", key: "videos", format: formatNumber },
    { label: "Thích trung bình / video", key: "likesPerVideo", format: (v) => formatCompact(Math.round(v)) },
    { label: "Thích / follower", key: "engagement", format: (v) => v.toFixed(1).replace(".", ","), hint: "Càng cao, khán giả càng tương tác" },
    { label: "Chiến dịch đã tham gia", key: "campaigns", format: formatNumber },
    { label: "Video đã lên", key: "posted", format: formatNumber },
    { label: "GMV chiến dịch", key: "gmv", format: formatVnd },
    { label: "Đơn từ chiến dịch", key: "campaignOrders", format: formatNumber },
    { label: "Chi phí", key: "cost", format: formatVnd },
    { label: "ROI", key: "roi", format: (v) => (v ? `${v.toFixed(1).replace(".", ",")}x` : "—") },
    { label: "Đơn ngoài gắn KOC", key: "externalOrders", format: formatNumber },
    { label: "Doanh số đơn ngoài", key: "externalRevenue", format: formatVnd },
  ];

  const slots = Array.from({ length: MAX }, (_, i) => ids[i]);

  return (
    <>
      <PageHeader title="So sánh KOC." description="Đặt tối đa 4 KOC cạnh nhau để chọn người phù hợp cho chiến dịch. Ô đậm là chỉ số tốt nhất." />

      <form method="get" className="mb-8 flex flex-wrap items-end gap-2">
        {slots.map((value, i) => (
          <select key={i} name="ids" defaultValue={value ?? ""} aria-label={`KOC ${i + 1}`} className="field h-10 min-h-10 w-[220px] rounded-full py-0 text-[13px] font-semibold">
            <option value="">KOC {i + 1}</option>
            {all.map((k) => (
              <option key={k.id} value={k.id}>{k.nickname} ({kocSubtitle(k)})</option>
            ))}
          </select>
        ))}
        <button type="submit" className={buttonClass("primary", "sm", "h-10")}>So sánh</button>
      </form>

      {rows.length < 2 ? (
        <EmptyState title="Chọn ít nhất 2 KOC.">Chọn từ các ô phía trên, hoặc tick nhiều KOC ở trang Danh sách KOC rồi bấm “So sánh”.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="num w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr>
                <th className="w-[220px]" />
                {rows.map(({ koc }) => (
                  <th key={koc.id} className="px-4 pb-6 text-left align-bottom font-normal">
                    <Link href={`/koc/${koc.id}`} className="group flex flex-col items-start gap-3">
                      <KocAvatar src={koc.avatarPath ? `/api/avatar/${koc.id}` : null} name={koc.nickname} size={72} />
                      <span>
                        <span className="block text-base font-semibold group-hover:underline">{koc.nickname}</span>
                        <span className="block text-[13px] text-muted">{kocSubtitle(koc)}</span>
                      </span>
                    </Link>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <LabelBadge map={kocStatus} value={koc.status} />
                      <span className="inline-flex h-6 items-center rounded-full bg-canvas-soft px-2.5 text-xs font-semibold text-muted">
                        {tierOf(koc.followers).label}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted">{koc.category?.name ?? "Chưa phân loại"}</p>
                    {koc.level ? <Badge tone={toneOf(koc.level.tone)} className="mt-2">{koc.level.name}</Badge> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map((metric) => {
                const values = rows.map((r) => r[metric.key] as number);
                const best = metric.key === "cost" ? null : Math.max(...values);
                return (
                  <tr key={metric.key}>
                    <th scope="row" className="border-t border-hairline-soft py-3 pr-4 text-left align-top font-normal text-muted">
                      {metric.label}
                      {metric.hint ? <span className="block text-xs text-faint">{metric.hint}</span> : null}
                    </th>
                    {values.map((v, i) => {
                      const isBest = best !== null && best > 0 && v === best;
                      return (
                        <td key={i} className="border-t border-hairline-soft px-4 py-3">
                          <span className={clsx("inline-flex rounded-full", isBest ? "bg-ink px-2.5 py-0.5 font-semibold text-white" : "")}>
                            {metric.format(v)}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
