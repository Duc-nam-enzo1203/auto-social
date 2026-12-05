import { Pencil, Trash2 } from "lucide-react";
import type { KocCampaignMember, KocMemberSample } from "@/generated/prisma/client";
import { formatDateTime, formatNumber, formatVnd, toDateInput } from "@/lib/format";
import { memberStatus } from "@/lib/labels";
import { Field } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { SamplePicker, type SampleValue } from "@/components/client/sample-picker";
import { removeMember, updateMember } from "./actions";

type Member = KocCampaignMember & { samples?: KocMemberSample[] };

function initialSamples(member: Member): SampleValue[] {
  if (member.samples?.length) {
    return member.samples.map((s) => ({ productId: s.productId, variantId: s.variantId, label: s.label, quantity: s.quantity, unitValue: s.unitValue }));
  }
  return member.sampleProduct ? [{ productId: null, variantId: null, label: member.sampleProduct, quantity: 1, unitValue: 0 }] : [];
}

/** Must be rendered inside a SampleCatalogProvider. */
export function MemberEditor({ member, title }: { member: Member; title?: string }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <ModalForm
        title={title ?? "Cập nhật tiến độ"}
        trigger={<Pencil />}
        triggerLabel="Cập nhật"
        triggerVariant="ghost"
        triggerSize="sm"
        triggerClassName="size-9 px-0"
        action={updateMember.bind(null, member.id)}
        width={660}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tiến độ">
            <select name="status" defaultValue={member.status} className="field">
              {Object.entries(memberStatus).map(([value, v]) => (
                <option key={value} value={value}>{v.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Ngày gửi mẫu">
            <input name="sampleSentAt" type="date" defaultValue={toDateInput(member.sampleSentAt)} className="field" />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Sản phẩm mẫu</legend>
          <SamplePicker initial={initialSamples(member)} />
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
          <Field label="Mã vận đơn">
            <input name="trackingCode" defaultValue={member.trackingCode ?? ""} className="field" />
          </Field>
          <Field label="Link video">
            <input name="videoUrl" type="url" defaultValue={member.videoUrl ?? ""} placeholder="Link video / bài đăng" className="field" />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {member.syncedAt ? (
            <div className="col-span-2 rounded-sm bg-canvas-soft px-3 py-2 text-sm">
              <span className="font-semibold">{formatVnd(member.gmv)}</span> · {formatNumber(member.ordersCount)} đơn ·{" "}
              {formatNumber(member.videoCount)} video gắn giỏ
              <span className="mt-0.5 block text-xs text-muted">Tự tính từ báo cáo TikTok, cập nhật {formatDateTime(member.syncedAt)}</span>
            </div>
          ) : (
            <>
              <Field label="GMV (₫)">
                <input name="gmv" defaultValue={member.gmv || ""} inputMode="numeric" className="field num" />
              </Field>
              <Field label="Số đơn">
                <input name="ordersCount" defaultValue={member.ordersCount || ""} inputMode="numeric" className="field num" />
              </Field>
            </>
          )}
          <Field label="Chi phí khác (₫)" hint="Booking, quà… Mẫu, ship, hoa hồng tự tính">
            <input name="cost" defaultValue={member.cost || ""} inputMode="numeric" className="field num" />
          </Field>
        </div>
        <Field label="Ghi chú">
          <textarea name="note" defaultValue={member.note ?? ""} rows={2} className="field" />
        </Field>
      </ModalForm>
      <ConfirmButton action={removeMember.bind(null, member.id)} message="Gỡ KOC khỏi chiến dịch này?" label="Gỡ khỏi chiến dịch" className="size-9 px-0">
        <Trash2 />
      </ConfirmButton>
    </div>
  );
}
