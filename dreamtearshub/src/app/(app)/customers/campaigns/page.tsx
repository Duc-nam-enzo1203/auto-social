import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { CustomerCampaign } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { addMonths, formatDate, formatNumber, formatVnd, startOfMonth, toDateInput } from "@/lib/format";
import { campaignMetric } from "@/lib/labels";
import { campaignActiveOn, evaluateCampaign } from "@/lib/customer-campaigns";
import { intParam, param } from "@/lib/queries";
import { Badge, EmptyState, Field, PageHeader, PersonAvatar, SectionTitle, Table, Td, Th, buttonClass } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteCustomerCampaign, saveCustomerCampaign } from "../actions";

export const metadata: Metadata = { title: "Chiến dịch khách hàng" };

function CampaignFields({ campaign }: { campaign?: CustomerCampaign }) {
  return (
    <>
      <Field label="Tên chiến dịch" required>
        <input name="name" defaultValue={campaign?.name} required placeholder="VD: Khách sỉ trên 20 triệu / tháng" className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Điều kiện tính theo">
          <select name="metric" defaultValue={campaign?.metric ?? "MONTHLY_REVENUE"} className="field">
            {Object.entries(campaignMetric).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Mức cần đạt" required hint="Số tiền (₫) hoặc số đơn">
          <input name="threshold" defaultValue={campaign?.threshold ?? ""} required inputMode="numeric" placeholder="20000000" className="field num" />
        </Field>
        <Field label="Áp dụng cho">
          <select name="customerType" defaultValue={campaign?.customerType ?? ""} className="field">
            <option value="">Mọi khách hàng</option>
            <option value="WHOLESALE">Chỉ khách sỉ</option>
            <option value="RETAIL">Chỉ khách lẻ</option>
          </select>
        </Field>
        <label className="flex h-11 items-center gap-2 self-end text-sm">
          <input type="checkbox" name="active" defaultChecked={campaign?.active ?? true} className="size-4 accent-ink" />
          Đang áp dụng
        </label>
        <Field label="Từ ngày">
          <input name="startDate" type="date" defaultValue={toDateInput(campaign?.startDate)} className="field" />
        </Field>
        <Field label="Đến ngày">
          <input name="endDate" type="date" defaultValue={toDateInput(campaign?.endDate)} className="field" />
        </Field>
      </div>
      <Field label="Ưu đãi / phần thưởng" required>
        <textarea name="reward" defaultValue={campaign?.reward ?? ""} required rows={2} placeholder="VD: Chiết khấu thêm 3% đơn tháng sau" className="field" />
      </Field>
      <Field label="Ghi chú">
        <textarea name="description" defaultValue={campaign?.description ?? ""} rows={2} className="field" />
      </Field>
    </>
  );
}

function conditionText(c: CustomerCampaign) {
  const target = c.metric === "MONTHLY_ORDERS" ? `${formatNumber(c.threshold)} đơn` : formatVnd(c.threshold);
  const who = c.customerType === "WHOLESALE" ? "Khách sỉ" : c.customerType === "RETAIL" ? "Khách lẻ" : "Khách";
  if (c.metric === "TOTAL_REVENUE") return `${who} mua tích lũy từ ${target}`;
  return `${who} đạt ${target} trong 1 tháng`;
}

export default async function CustomerCampaignsPage({ searchParams }: PageProps<"/customers/campaigns">) {
  const user = await requireUser();
  const sp = await searchParams;
  const campaigns = await db.customerCampaign.findMany({ orderBy: [{ active: "desc" }, { createdAt: "desc" }] });
  const selected = campaigns.find((c) => c.id === intParam(sp, "id")) ?? campaigns[0];

  const monthParam = param(sp, "month");
  const month = /^\d{4}-\d{2}$/.test(monthParam) ? new Date(Number(monthParam.slice(0, 4)), Number(monthParam.slice(5)) - 1, 1) : startOfMonth(new Date());
  const monthKey = toDateInput(month).slice(0, 7);
  const ownerFilter = isAdmin(user) ? undefined : user.id;

  const qualifiedCounts = await Promise.all(
    campaigns.map(async (c) => (await evaluateCampaign(c, new Date(), ownerFilter)).filter((r) => r.qualified).length),
  );
  const results = selected ? await evaluateCampaign(selected, month, ownerFilter) : [];
  const qualified = results.filter((r) => r.qualified);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(startOfMonth(new Date()), -i));

  return (
    <>
      <PageHeader
        title="Chiến dịch khách hàng."
        description="Đặt điều kiện thưởng, ví dụ khách sỉ đặt từ 20 triệu một tháng. App tự tính ai đã đạt và nhắc người phụ trách."
        actions={
          <ModalForm title="Tạo chiến dịch khách hàng" trigger={<><Plus /> Tạo chiến dịch</>} action={saveCustomerCampaign.bind(null, null)} submitLabel="Tạo" width={620}>
            <CampaignFields />
          </ModalForm>
        }
      />

      {campaigns.length === 0 ? (
        <EmptyState title="Chưa có chiến dịch nào." />
      ) : (
        <div className="grid gap-12 xl:grid-cols-[360px_minmax(0,1fr)]">
          <nav aria-label="Danh sách chiến dịch" className="flex flex-col gap-1">
            {campaigns.map((c, i) => {
              const active = c.id === selected?.id;
              const running = campaignActiveOn(c, new Date());
              return (
                <Link
                  key={c.id}
                  href={`?id=${c.id}`}
                  aria-current={active ? "page" : undefined}
                  className={clsx("rounded-sm px-5 py-4 transition-colors", active ? "bg-canvas-soft" : "hover:bg-canvas-soft/60")}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold">{c.name}</span>
                    {running ? null : <Badge>Tạm dừng</Badge>}
                  </div>
                  <p className="mt-1 text-[13px] text-muted">{conditionText(c)}</p>
                  <p className="num mt-2 text-xs">
                    <span className="font-semibold">{qualifiedCounts[i]}</span>
                    <span className="text-muted"> khách đã đạt {c.metric === "TOTAL_REVENUE" ? "" : "tháng này"}</span>
                  </p>
                </Link>
              );
            })}
          </nav>

          {selected ? (
            <section className="min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-h4 font-[650]">{selected.name}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {conditionText(selected)}
                    {selected.startDate || selected.endDate ? ` · ${formatDate(selected.startDate)} – ${selected.endDate ? formatDate(selected.endDate) : "…"}` : ""}
                  </p>
                  <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3.5 py-1.5 text-sm font-semibold text-accent">
                    Thưởng: {selected.reward}
                  </p>
                </div>
                <div className="flex gap-2">
                  <ModalForm title="Sửa chiến dịch" trigger={<><Pencil /> Sửa</>} triggerVariant="outline" triggerSize="sm" action={saveCustomerCampaign.bind(null, selected.id)} width={620}>
                    <CampaignFields campaign={selected} />
                  </ModalForm>
                  <ConfirmButton action={deleteCustomerCampaign.bind(null, selected.id)} message={`Xóa chiến dịch “${selected.name}”?`} label="Xóa chiến dịch">
                    <Trash2 />
                  </ConfirmButton>
                </div>
              </div>

              <SectionTitle
                className="mt-10"
                title={selected.metric === "TOTAL_REVENUE" ? "Tiến độ khách hàng." : `Tháng ${month.getMonth() + 1}/${month.getFullYear()}.`}
                action={
                  selected.metric === "TOTAL_REVENUE" ? null : (
                    <div className="flex gap-1 overflow-x-auto">
                      {months.map((m) => {
                        const key = toDateInput(m).slice(0, 7);
                        return (
                          <Link
                            key={key}
                            href={`?id=${selected.id}&month=${key}`}
                            className={buttonClass(key === monthKey ? "primary" : "ghost", "sm", "num")}
                          >
                            T{m.getMonth() + 1}
                          </Link>
                        );
                      })}
                    </div>
                  )
                }
              />
              <p className="mb-4 text-sm text-muted">
                <span className="font-semibold text-ink">{qualified.length}</span> khách đã đạt · {results.length - qualified.length} khách đang tiến tới
              </p>

              {results.length === 0 ? (
                <EmptyState title="Chưa có khách nào phát sinh đơn trong kỳ này." />
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Khách hàng</Th>
                      <Th align="right">Số đơn</Th>
                      <Th align="right">Doanh số</Th>
                      <Th className="w-[220px]">Tiến độ</Th>
                      {isAdmin(user) ? <Th>Phụ trách</Th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => (
                      <tr key={r.customerId}>
                        <Td>
                          <Link href={`/customers/${r.customerId}`} className="flex items-center gap-3">
                            <PersonAvatar name={r.name} size={32} />
                            <span>
                              <span className="block font-semibold hover:underline">{r.name}</span>
                              <span className="block text-xs text-muted">{r.phone ?? "—"}</span>
                            </span>
                          </Link>
                        </Td>
                        <Td align="right">{formatNumber(r.orders)}</Td>
                        <Td align="right" className="font-semibold whitespace-nowrap">{formatVnd(r.revenue)}</Td>
                        <Td>
                          <div className="flex items-center gap-3">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-canvas-soft">
                              <div className={clsx("h-full rounded-full", r.qualified ? "bg-accent" : "bg-ink")} style={{ width: `${r.progress * 100}%` }} />
                            </div>
                            {r.qualified ? <Badge tone="accent">Đạt</Badge> : <span className="num w-10 text-right text-xs text-muted">{Math.round(r.progress * 100)}%</span>}
                          </div>
                        </Td>
                        {isAdmin(user) ? <Td className="whitespace-nowrap text-muted">{r.ownerName}</Td> : null}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
