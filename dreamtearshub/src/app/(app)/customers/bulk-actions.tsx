"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";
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
import { bulkDeleteCustomers, bulkUpdateCustomers } from "./actions";

type Option = { id: number; name: string };

export function CustomerBulkForm({ children, owners, sources }: { children: ReactNode; owners: Option[] | null; sources: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { ids, total, toggleAll } = useBulkSelection(ref, "ids");
  const [notice, setNotice] = useBulkNotice();
  const [editing, setEditing] = useState(false);
  const [sourceMode, setSourceMode] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const finish = (result: BulkResult) => {
    setNotice(result);
    if (result.ok) toggleAll(false);
  };

  const remove = () => {
    if (!window.confirm(`Xóa vĩnh viễn ${ids.length} khách hàng đã chọn?\nĐơn hàng cũ vẫn giữ tên và SĐT khách.`)) return;
    startTransition(async () => finish(await bulkDeleteCustomers(ids)));
  };

  return (
    <SelectionProvider value={{ count: ids.length, total, toggleAll }}>
      <div ref={ref}>
        {children}
        <BulkBar count={ids.length} noun="khách" onClear={() => toggleAll(false)}>
          <button
            type="button"
            onClick={() => {
              setError("");
              setSourceMode("");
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
      </div>
      {notice}
      <BulkDialog
        open={editing}
        title={`Sửa ${ids.length} khách hàng đã chọn`}
        description="Ô để trống sẽ giữ nguyên."
        pending={pending}
        error={error}
        onClose={() => setEditing(false)}
        onSubmit={(fd) =>
          startTransition(async () => {
            const result = await bulkUpdateCustomers(ids, fd);
            if (result.error) return setError(result.error);
            setEditing(false);
            finish(result);
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Loại khách">
            <select name="type" defaultValue="" className="field">
              <option value="">— Giữ nguyên —</option>
              <option value="RETAIL">Khách lẻ</option>
              <option value="WHOLESALE">Khách sỉ</option>
            </select>
          </Field>
          {owners ? (
            <Field label="Người phụ trách">
              <select name="ownerId" defaultValue="" className="field">
                <option value="">— Giữ nguyên —</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </Field>
          ) : null}
          <Field label="Nguồn khách">
            <select name="sourceMode" value={sourceMode} onChange={(e) => setSourceMode(e.target.value)} className="field">
              <option value="">— Giữ nguyên —</option>
              <option value="set">Đặt nguồn mới</option>
              <option value="clear">Xóa nguồn</option>
            </select>
          </Field>
          {sourceMode === "set" ? (
            <Field label="Nguồn">
              <input name="source" list="bulk-customer-sources" required placeholder="VD: Facebook" className="field" />
            </Field>
          ) : null}
          <Field label="Cộng / trừ điểm" hint="Số âm để trừ, VD: -20. Cộng dồn vào điểm hiện có.">
            <input name="points" inputMode="numeric" placeholder="VD: 50" className="field num" />
          </Field>
        </div>
        <datalist id="bulk-customer-sources">
          {sources.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </BulkDialog>
    </SelectionProvider>
  );
}
