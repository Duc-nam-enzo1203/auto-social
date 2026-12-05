import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatDate, formatNumber, formatVnd, startOfMonth, toDateInput } from "@/lib/format";
import { campaignMetric, countsAsRevenue, customerType, issueStatus, issueType, orderStatus } from "@/lib/labels";
import { campaignActiveOn, evaluateCampaign } from "@/lib/customer-campaigns";
import { getLoyaltyConfig, nextTier, pointsFromSpend, tierFor } from "@/lib/loyalty";
import { Badge, ButtonLink, LabelBadge, PersonAvatar, SectionTitle, Stat, StatStrip, Table, Td, Th } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteCustomer, saveCustomer } from "../actions";
import { CustomerFields } from "../customer-fields";

export const metadata: Metadata = { title: "Khách hàng" };

export default async function CustomerDetailPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const customer = await db.customer.findUnique({
    where: { id },
    include: {
      owner: { select: { name: true } },
      orders: { orderBy: { orderDate: "desc" }, include: { items: true } },
      issues: { orderBy: { issueDate: "desc" } },
    },
  });
  if (!customer || (!isAdmin(user) && customer.ownerId !== user.id)) notFound();

  const owners = isAdmin(user) ? await db.user.findMany({ where: { active: true }, select: { id: true, name: true } }) : null;
  const now = new Date();
  const counted = customer.orders.filter(countsAsRevenue);
  const spent = counted.reduce((s, o) => s + o.total, 0);
  const thisMonth = counted.filter((o) => o.orderDate >= startOfMonth(now)).reduce((s, o) => s + o.total, 0);

  const loyalty = await getLoyaltyConfig();
  const earningOrders = customer.orders.filter((o) =>
    !o.isExchange && !o.isKoc && (loyalty.basis === "DELIVERED" ? o.status === "DELIVERED" : countsAsRevenue(o)),
  );
  const earned = pointsFromSpend(earningOrders.reduce((s, o) => s + o.total, 0), loyalty);
  const points = Math.max(0, earned + customer.bonusPoints);
  const tier = tierFor(points, loyalty.tiers);
  const next = nextTier(points, loyalty.tiers);

  const campaigns = (await db.customerCampaign.findMany({ where: { active: true } })).filter(
    (c) => campaignActiveOn(c, now) && (!c.customerType || c.customerType === customer.type),
  );
  const progress = await Promise.all(
    campaigns.map(async (c) => {
      const result = (await evaluateCampaign(c, now)).find((r) => r.customerId === customer.id);
      return { campaign: c, value: result?.value ?? 0, progress: result?.progress ?? 0, qualified: result?.qualified ?? false };
    }),
  );

  return (
    <>
      <Link href="/customers" className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Khách hàng
      </Link>

      <header className="mb-10 flex flex-wrap items-start gap-5">
        <PersonAvatar name={customer.name} size={72} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-h2 font-[650]">{customer.name}</h1>
            <LabelBadge map={customerType} value={customer.type} />
            {tier ? <Badge tone="accent">{tier.name}</Badge> : null}
          </div>
          <p className="mt-1.5 text-base font-light text-muted">
            {[customer.phone, customer.email, customer.address].filter(Boolean).join(" · ") || "Chưa có thông tin liên hệ"}
          </p>
          <p className="mt-1 text-xs text-faint">
            Phụ trách: {customer.owner.name}
            {customer.source ? ` · nguồn ${customer.source}` : ""}
            {customer.birthday ? ` · sinh nhật ${formatDate(customer.birthday)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/orders/external/new?customer=${customer.id}&date=${toDateInput(now)}`}><Plus /> Lên đơn</ButtonLink>
          <ModalForm title="Sửa khách hàng" trigger={<><Pencil /> Sửa</>} triggerVariant="outline" action={saveCustomer.bind(null, customer.id)} width={600}>
            <CustomerFields customer={customer} owners={owners} currentUserId={user.id} />
          </ModalForm>
          <ConfirmButton action={deleteCustomer.bind(null, customer.id)} message={`Xóa khách ${customer.name}? Đơn hàng cũ vẫn được giữ lại.`} size="md" label="Xóa khách">
            <Trash2 />
          </ConfirmButton>
        </div>
      </header>

      <StatStrip>
        <Stat label="Tổng mua" value={formatVnd(spent)} note={`${formatNumber(counted.length)} đơn thành công`} />
        <Stat label="Tháng này" value={formatVnd(thisMonth)} />
        <Stat label="Trung bình / đơn" value={formatVnd(counted.length ? Math.round(spent / counted.length) : 0)} />
        <Stat label="Khiếu nại / tráo" value={formatNumber(customer.issues.length)} noteTone={customer.issues.length ? "danger" : "muted"} note={customer.issues.length ? "Lưu ý khi giao dịch" : "Không có"} />
      </StatStrip>

      {loyalty.tiers.length > 0 ? (
        <section className="mt-12">
          <SectionTitle title="Tích điểm." />
          <div className="rounded-md bg-canvas-soft px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="num text-h3 font-[650]">{formatNumber(points)} điểm</p>
                <p className="text-sm text-muted">
                  {formatNumber(earned)} điểm từ đơn hàng
                  {customer.bonusPoints ? ` · ${customer.bonusPoints > 0 ? "+" : "−"}${formatNumber(Math.abs(customer.bonusPoints))} điều chỉnh tay` : ""}
                </p>
              </div>
              {tier ? (
                <Badge tone="accent">{tier.name}{tier.discountPercent ? ` · giảm ${tier.discountPercent}% mỗi đơn` : ""}</Badge>
              ) : (
                <Badge>Chưa có hạng</Badge>
              )}
            </div>
            {next ? (
              <>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-hairline">
                  <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (points / next.minPoints) * 100)}%` }} />
                </div>
                <p className="num mt-2 text-xs text-muted">
                  Còn {formatNumber(next.minPoints - points)} điểm (≈ {formatVnd((next.minPoints - points) * loyalty.amountPerPoint)}) để lên hạng {next.name}
                  {next.discountPercent ? ` (giảm ${next.discountPercent}%)` : ""}
                </p>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {progress.length > 0 ? (
        <section className="mt-12">
          <SectionTitle title="Chiến dịch ưu đãi." />
          <ul className="flex flex-col gap-4">
            {progress.map(({ campaign, value, progress: p, qualified }) => (
              <li key={campaign.id} className="rounded-md bg-canvas-soft px-6 py-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <Link href={`/customers/campaigns?id=${campaign.id}`} className="font-semibold hover:underline">{campaign.name}</Link>
                    <p className="text-sm text-muted">Thưởng: {campaign.reward}</p>
                  </div>
                  {qualified ? <Badge tone="accent">Đã đạt</Badge> : <Badge>{Math.round(p * 100)}%</Badge>}
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-hairline">
                  <div className={qualified ? "h-full rounded-full bg-accent" : "h-full rounded-full bg-ink"} style={{ width: `${p * 100}%` }} />
                </div>
                <p className="num mt-2 text-xs text-muted">
                  {campaignMetric[campaign.metric]}:{" "}
                  {campaign.metric === "MONTHLY_ORDERS" ? `${value} / ${campaign.threshold} đơn` : `${formatVnd(value)} / ${formatVnd(campaign.threshold)}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-12">
        <SectionTitle title="Lịch sử đơn." />
        {customer.orders.length === 0 ? (
          <p className="rounded-sm bg-canvas-soft px-5 py-6 text-sm text-muted">Khách chưa có đơn nào.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Ngày</Th>
                <Th>Mã đơn</Th>
                <Th>Sản phẩm</Th>
                <Th align="right">Tổng tiền</Th>
                <Th>Trạng thái</Th>
              </tr>
            </thead>
            <tbody>
              {customer.orders.map((o) => (
                <tr key={o.id}>
                  <Td className="whitespace-nowrap">{formatDate(o.orderDate)}</Td>
                  <Td><Link href={`/orders/${o.id}`} className="font-semibold hover:underline">{o.code}</Link></Td>
                  <Td className="max-w-[360px]"><span className="line-clamp-2">{o.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}</span></Td>
                  <Td align="right" className="font-semibold whitespace-nowrap">{formatVnd(o.total)}</Td>
                  <Td><LabelBadge map={orderStatus} value={o.status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      {customer.issues.length > 0 ? (
        <section className="mt-12">
          <SectionTitle title="Khiếu nại & tráo hàng." />
          <ul className="flex flex-col">
            {customer.issues.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 border-t border-hairline-soft py-3 first:border-t-0">
                <span className="num w-24 text-sm text-muted">{formatDate(i.issueDate)}</span>
                <span className="min-w-0 flex-1 font-semibold">{i.reason}</span>
                <LabelBadge map={issueType} value={i.type} />
                <LabelBadge map={issueStatus} value={i.status} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {customer.note ? <p className="mt-10 rounded-sm bg-canvas-soft px-5 py-4 text-sm whitespace-pre-line">{customer.note}</p> : null}
    </>
  );
}
