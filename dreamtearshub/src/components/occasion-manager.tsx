import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Occasion } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { occasionDateLabel } from "@/lib/occasions";
import { occasionType } from "@/lib/labels";
import { Badge, EmptyState, Field, LabelBadge, SectionTitle, Table, Td, Th } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteOccasion, saveOccasion } from "@/app/(app)/occasion-actions";

function dateValue(o?: Occasion) {
  if (!o?.month || !o.day) return "";
  const year = o.year ?? new Date().getFullYear();
  return `${year}-${String(o.month).padStart(2, "0")}-${String(o.day).padStart(2, "0")}`;
}

function OccasionFields({ occasion, birthdayOnly }: { occasion?: Occasion; birthdayOnly?: boolean }) {
  const isBirthday = birthdayOnly || occasion?.type === "BIRTHDAY";
  return (
    <>
      {isBirthday ? (
        <input type="hidden" name="type" value="BIRTHDAY" />
      ) : (
        <Field label="Loại">
          <select name="type" defaultValue={occasion?.type ?? "HOLIDAY"} className="field">
            <option value="HOLIDAY">Ngày lễ</option>
            <option value="SALE">Ngày sale</option>
          </select>
        </Field>
      )}
      <Field label="Tên" required>
        <input name="name" defaultValue={occasion?.name ?? (isBirthday ? "Sinh nhật" : "")} required placeholder="VD: Sale 11.11" className="field" />
      </Field>
      {isBirthday ? null : (
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Ngày diễn ra" required>
            <input name="date" type="date" defaultValue={dateValue(occasion)} required className="field" />
          </Field>
          <label className="flex h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="yearly" defaultChecked={occasion ? occasion.year === null : true} className="size-4 accent-ink" />
            Lặp lại hằng năm
          </label>
        </div>
      )}
      <Field label="Ưu đãi / quà tặng" required>
        <textarea name="offer" defaultValue={occasion?.offer ?? ""} required rows={2} placeholder="VD: Giảm 10% + tặng kèm mặt nạ" className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[160px_1fr] sm:items-end">
        <Field label="Nhắc trước (ngày)">
          <input name="daysBefore" type="number" min={0} max={60} defaultValue={occasion?.daysBefore ?? 3} className="field num" />
        </Field>
        <label className="flex h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={occasion?.active ?? true} className="size-4 accent-ink" />
          Đang bật thông báo
        </label>
      </div>
    </>
  );
}

export async function OccasionManager({ audience }: { audience: "KOC" | "CUSTOMER" }) {
  const occasions = await db.occasion.findMany({
    where: { audience },
    orderBy: [{ type: "asc" }, { month: "asc" }, { day: "asc" }],
  });
  const birthday = occasions.find((o) => o.type === "BIRTHDAY");
  const others = occasions.filter((o) => o.type !== "BIRTHDAY");
  const who = audience === "KOC" ? "KOC" : "khách hàng";

  return (
    <>
      <section>
        <SectionTitle title="Sinh nhật." />
        {birthday ? (
          <div className="flex flex-wrap items-center gap-4 rounded-md bg-canvas-soft px-6 py-5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="font-semibold">{birthday.name}</p>
                {birthday.active ? <Badge tone="success">Đang bật</Badge> : <Badge>Đang tắt</Badge>}
              </div>
              <p className="mt-1 text-sm">
                <span className="text-muted">Ưu đãi: </span>
                {birthday.offer}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                Nhắc trước {birthday.daysBefore} ngày cho người phụ trách {who}. Ngày sinh lấy từ hồ sơ từng {who}.
              </p>
            </div>
            <ModalForm title={`Ưu đãi sinh nhật ${who}`} trigger={<><Pencil /> Sửa</>} triggerVariant="outline" triggerSize="sm" action={saveOccasion.bind(null, audience, birthday.id)}>
              <OccasionFields occasion={birthday} birthdayOnly />
            </ModalForm>
          </div>
        ) : (
          <EmptyState
            title="Chưa đặt ưu đãi sinh nhật."
            action={
              <ModalForm title={`Ưu đãi sinh nhật ${who}`} trigger={<><Plus /> Đặt ưu đãi sinh nhật</>} action={saveOccasion.bind(null, audience, null)}>
                <OccasionFields birthdayOnly />
              </ModalForm>
            }
          />
        )}
      </section>

      <section className="mt-12">
        <SectionTitle
          title="Ngày lễ & ngày sale."
          action={
            <ModalForm title="Thêm ngày lễ / ngày sale" trigger={<><Plus /> Thêm dịp</>} triggerSize="sm" action={saveOccasion.bind(null, audience, null)}>
              <OccasionFields />
            </ModalForm>
          }
        />
        {others.length === 0 ? (
          <EmptyState title="Chưa có ngày lễ hay ngày sale nào." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dịp</Th>
                <Th>Ngày</Th>
                <Th>Ưu đãi / quà tặng</Th>
                <Th align="right">Nhắc trước</Th>
                <Th>Thông báo</Th>
                <Th><span className="sr-only">Thao tác</span></Th>
              </tr>
            </thead>
            <tbody>
              {others.map((o) => (
                <tr key={o.id}>
                  <Td>
                    <span className="block font-semibold">{o.name}</span>
                    <LabelBadge map={occasionType} value={o.type} />
                  </Td>
                  <Td className="whitespace-nowrap">{occasionDateLabel(o)}</Td>
                  <Td className="max-w-[360px]">{o.offer}</Td>
                  <Td align="right">{o.daysBefore} ngày</Td>
                  <Td>{o.active ? <Badge tone="success">Bật</Badge> : <Badge>Tắt</Badge>}</Td>
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      <ModalForm
                        title={`Sửa · ${o.name}`}
                        trigger={<Pencil />}
                        triggerLabel="Sửa"
                        triggerVariant="ghost"
                        triggerSize="sm"
                        triggerClassName="size-9 px-0"
                        action={saveOccasion.bind(null, audience, o.id)}
                      >
                        <OccasionFields occasion={o} />
                      </ModalForm>
                      <ConfirmButton action={deleteOccasion.bind(null, o.id)} message={`Xóa “${o.name}”?`} label="Xóa" className="size-9 px-0">
                        <Trash2 />
                      </ConfirmButton>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </>
  );
}
