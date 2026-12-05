"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Columns3, Pencil, Trash2 } from "lucide-react";
import { Field } from "@/components/ui";
import {
  BulkBar,
  BulkDialog,
  SelectionProvider,
  barButton,
  barDanger,
  useBulkNotice,
  useBulkSelection,
  type BulkResult,
} from "@/components/client/bulk-select";
import { kocStatus } from "@/lib/labels";
import { bulkDeleteKocs, bulkUpdateKocs } from "./actions";

type Option = { id: number; name: string };

const keep = <option value="">— Giữ nguyên —</option>;

/**
 * Wraps the KOC table: tracks checked rows and shows a floating bar with bulk actions.
 * The form itself still GETs /koc/compare for the compare button.
 */
export function KocBulkForm({
  children,
  campaigns,
  categories,
  levels,
  users,
}: {
  children: ReactNode;
  campaigns: Option[];
  categories: Option[];
  levels: Option[];
  users: Option[] | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { ids, total, toggleAll } = useBulkSelection(formRef, "ids");
  const [notice, setNotice] = useBulkNotice();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const finish = (result: BulkResult) => {
    setNotice(result);
    if (result.ok) toggleAll(false);
  };

  const remove = () => {
    if (!window.confirm(`Xóa vĩnh viễn ${ids.length} KOC đã chọn?\nTiến độ trong chiến dịch và số liệu video TikTok của các KOC này cũng bị xóa. Đơn hàng vẫn được giữ.`)) return;
    startTransition(async () => finish(await bulkDeleteKocs(ids)));
  };

  const canCompare = ids.length >= 2 && ids.length <= 4;

  return (
    <SelectionProvider value={{ count: ids.length, total, toggleAll }}>
      <form ref={formRef} action="/koc/compare" method="get">
        {children}
        <BulkBar count={ids.length} noun="KOC" onClear={() => toggleAll(false)}>
          <button type="submit" disabled={!canCompare} title={canCompare ? undefined : "Chọn 2–4 KOC để so sánh"} className={barButton}>
            <Columns3 /> So sánh
          </button>
          <button
            type="button"
            onClick={() => {
              setError("");
              setEditing(true);
            }}
            className={barButton}
          >
            <Pencil /> Sửa hàng loạt
          </button>
          <button type="button" onClick={remove} disabled={pending} className={barDanger}>
            <Trash2 /> {pending ? "Đang xóa…" : "Xóa"}
          </button>
        </BulkBar>
      </form>
      {notice}
      <BulkDialog
        open={editing}
        title={`Sửa ${ids.length} KOC đã chọn`}
        description="Chỉ những mục bạn chọn mới được thay đổi, còn lại giữ nguyên."
        pending={pending}
        error={error}
        onClose={() => setEditing(false)}
        onSubmit={(fd) =>
          startTransition(async () => {
            const result = await bulkUpdateKocs(ids, fd);
            if (result.error) return setError(result.error);
            setEditing(false);
            finish(result);
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Trạng thái">
            <select name="status" defaultValue="" className="field">
              {keep}
              {Object.entries(kocStatus).map(([value, v]) => (
                <option key={value} value={value}>{v.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Phân loại">
            <select name="categoryId" defaultValue="" className="field">
              {keep}
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              <option value="none">Bỏ phân loại</option>
            </select>
          </Field>
          <Field label="Đánh giá">
            <select name="levelId" defaultValue="" className="field">
              {keep}
              {levels.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
              <option value="none">Bỏ đánh giá</option>
            </select>
          </Field>
          {users ? (
            <Field label="Người phụ trách">
              <select name="ownerId" defaultValue="" className="field">
                {keep}
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
                <option value="none">Chưa giao ai</option>
              </select>
            </Field>
          ) : null}
        </div>
        <Field label="Thêm vào chiến dịch" hint="KOC đã có trong chiến dịch sẽ được bỏ qua.">
          <select name="campaignId" defaultValue="" className="field">
            <option value="">— Không thêm —</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
      </BulkDialog>
    </SelectionProvider>
  );
}
