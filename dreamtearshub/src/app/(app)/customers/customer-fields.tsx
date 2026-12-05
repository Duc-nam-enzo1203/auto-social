import type { Customer } from "@/generated/prisma/client";
import { toDateInput } from "@/lib/format";
import { Field } from "@/components/ui";

export function CustomerFields({
  customer,
  owners,
  currentUserId,
}: {
  customer?: Customer;
  owners: { id: number; name: string }[] | null;
  currentUserId: number;
}) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tên khách hàng" required className="sm:col-span-2">
          <input name="name" defaultValue={customer?.name} required className="field" />
        </Field>
        <Field label="Số điện thoại">
          <input name="phone" defaultValue={customer?.phone ?? ""} inputMode="tel" className="field" />
        </Field>
        <Field label="Loại khách">
          <select name="type" defaultValue={customer?.type ?? "RETAIL"} className="field">
            <option value="RETAIL">Khách lẻ</option>
            <option value="WHOLESALE">Khách sỉ</option>
          </select>
        </Field>
        <Field label="Sinh nhật">
          <input name="birthday" type="date" defaultValue={toDateInput(customer?.birthday)} className="field" />
        </Field>
        <Field label="Email">
          <input name="email" type="email" defaultValue={customer?.email ?? ""} className="field" />
        </Field>
        <Field label="Địa chỉ" className="sm:col-span-2">
          <input name="address" defaultValue={customer?.address ?? ""} className="field" />
        </Field>
        <Field label="Nguồn khách" hint="Facebook, Zalo, giới thiệu…">
          <input name="source" defaultValue={customer?.source ?? ""} className="field" />
        </Field>
        {owners ? (
          <Field label="Tài khoản phụ trách">
            <select name="ownerId" defaultValue={customer?.ownerId ?? currentUserId} className="field">
              {owners.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      <Field label="Ghi chú">
        <textarea name="note" defaultValue={customer?.note ?? ""} rows={2} className="field" />
      </Field>
    </>
  );
}
