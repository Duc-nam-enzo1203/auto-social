import type { KocCampaign } from "@/generated/prisma/client";
import { toDateInput } from "@/lib/format";
import { campaignStatus, campaignTypes } from "@/lib/labels";
import { Field } from "@/components/ui";
import { ProductPicker, type PickerProduct } from "./product-picker";

export function CampaignFields({
  campaign,
  catalog,
  selected = [],
}: {
  campaign?: KocCampaign;
  catalog: PickerProduct[];
  selected?: string[];
}) {
  return (
    <>
      <Field label="Tên chiến dịch" required>
        <input name="name" defaultValue={campaign?.name} required placeholder="VD: Gửi mẫu serum mới tháng 11" className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại chiến dịch">
          <select name="type" defaultValue={campaign?.type ?? "SAMPLE"} className="field">
            {Object.entries(campaignTypes).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
        <Field label="Trạng thái">
          <select name="status" defaultValue={campaign?.status ?? "RUNNING"} className="field">
            {Object.entries(campaignStatus).map(([value, v]) => (
              <option key={value} value={value}>{v.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Bắt đầu">
          <input name="startDate" type="date" defaultValue={toDateInput(campaign?.startDate ?? new Date())} className="field" />
        </Field>
        <Field label="Kết thúc">
          <input name="endDate" type="date" defaultValue={toDateInput(campaign?.endDate)} className="field" />
        </Field>
        <Field label="Hoa hồng (%)">
          <input name="commissionRate" defaultValue={campaign?.commissionRate ?? ""} inputMode="decimal" className="field num" />
        </Field>
        <Field label="Phí ship / KOC (₫)">
          <input name="shippingFee" defaultValue={campaign?.shippingFee ?? ""} placeholder="VD: 30k" className="field num" />
        </Field>
      </div>
      <p className="-mt-1 text-xs text-muted">
        Ngân sách = giá trị sản phẩm mẫu gán cho từng KOC + ship. Tổng chi phí = mẫu của KOC đã gửi + hoa hồng (% × doanh thu) + chi phí khác nhập ở từng KOC.
      </p>
      <Field label="Sản phẩm áp dụng / hàng mẫu">
        <input name="products" defaultValue={campaign?.products ?? ""} className="field" />
      </Field>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-xs font-semibold">Sản phẩm TikTok Shop để đối chiếu video gắn giỏ</legend>
        <ProductPicker products={catalog} selected={selected} />
      </fieldset>
      <Field label="Mô tả, yêu cầu với KOC">
        <textarea name="description" defaultValue={campaign?.description ?? ""} rows={3} className="field" />
      </Field>
    </>
  );
}
