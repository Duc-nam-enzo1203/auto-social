import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatNumber, formatVnd } from "@/lib/format";
import { getLoyaltyConfig, pointsOf, tierFor } from "@/lib/loyalty";
import { Badge, Field, PageHeader, SectionTitle, Table, Td, Th } from "@/components/ui";
import { ActionForm } from "@/components/client/modal-form";
import { saveLoyalty } from "../actions";
import { TierEditor } from "./tier-editor";

export const metadata: Metadata = { title: "Tích điểm khách hàng" };

export default async function LoyaltyPage() {
  const user = await requireUser();
  const admin = isAdmin(user);
  const loyalty = await getLoyaltyConfig();

  const customers = await db.customer.findMany({ where: admin ? {} : { ownerId: user.id }, select: { id: true, bonusPoints: true } });
  const points = await pointsOf(customers, loyalty);
  const counts = new Map<number | null, number>();
  for (const c of customers) {
    const id = tierFor(points.get(c.id) ?? 0, loyalty.tiers)?.id ?? null;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const basisLabel = loyalty.basis === "DELIVERED" ? "đơn đã giao thành công" : "mọi đơn tính doanh thu (trừ đơn hủy, hoàn)";

  return (
    <>
      <PageHeader
        title="Tích điểm khách hàng."
        description={`Mỗi ${formatVnd(loyalty.amountPerPoint)} từ ${basisLabel} = 1 điểm. Đơn đổi trả và đơn gửi KOC không tích điểm. Điểm chỉ dùng để xếp hạng, không bị trừ khi khách được giảm giá.`}
        actions={<Link href="/customers" className="text-sm font-semibold hover:underline">← Khách hàng</Link>}
      />

      <div className="grid max-w-[920px] gap-14">
        <section>
          <SectionTitle title="Phân bố hạng." />
          <Table>
            <thead>
              <tr>
                <Th>Hạng</Th>
                <Th align="right">Từ điểm</Th>
                <Th align="right">Giảm giá</Th>
                <Th align="right">Số khách</Th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <Td className="text-muted">Chưa có hạng</Td>
                <Td align="right" className="text-muted">—</Td>
                <Td align="right" className="text-muted">—</Td>
                <Td align="right">
                  <Link href="/customers?tier=none" className="font-semibold hover:underline">{formatNumber(counts.get(null) ?? 0)}</Link>
                </Td>
              </tr>
              {loyalty.tiers.map((t) => (
                <tr key={t.id}>
                  <Td><Badge tone="accent">{t.name}</Badge></Td>
                  <Td align="right">{formatNumber(t.minPoints)}</Td>
                  <Td align="right" className="font-semibold">{t.discountPercent ? `−${t.discountPercent}%` : "—"}</Td>
                  <Td align="right">
                    <Link href={`/customers?tier=${t.id}`} className="font-semibold hover:underline">{formatNumber(counts.get(t.id) ?? 0)}</Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>

        {admin ? (
          <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
            <div>
              <SectionTitle title="Cấu hình." />
              <p className="text-sm text-muted">
                Khi lên đơn và chọn khách đã có hạng, ô giảm giá tự điền theo % của hạng (vẫn sửa tay được). Cộng / trừ điểm thủ công bằng cách chọn khách ở danh sách và bấm “Sửa hàng loạt”.
              </p>
            </div>
            <ActionForm action={saveLoyalty}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tính điểm từ">
                  <select name="basis" defaultValue={loyalty.basis} className="field">
                    <option value="DELIVERED">Đơn đã giao thành công</option>
                    <option value="REVENUE">Mọi đơn tính doanh thu</option>
                  </select>
                </Field>
                <Field label="Số tiền cho 1 điểm (₫)" required>
                  <input name="amountPerPoint" defaultValue={loyalty.amountPerPoint} inputMode="numeric" required placeholder="VD: 10k" className="field num" />
                </Field>
              </div>
              <TierEditor initial={loyalty.tiers} />
            </ActionForm>
          </section>
        ) : null}
      </div>
    </>
  );
}
