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
import { bulkDeleteProducts, bulkUpdateProducts } from "./actions";

export function ProductBulkForm({ children, categories }: { children: ReactNode; categories: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { ids, total, toggleAll } = useBulkSelection(ref, "ids");
  const [notice, setNotice] = useBulkNotice();
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const finish = (result: BulkResult) => {
    setNotice(result);
    if (result.ok) toggleAll(false);
  };

  const remove = () => {
    if (!window.confirm(`Xóa vĩnh viễn ${ids.length} sản phẩm đã chọn?\nĐơn hàng cũ vẫn giữ tên và giá sản phẩm.`)) return;
    startTransition(async () => finish(await bulkDeleteProducts(ids)));
  };

  return (
    <SelectionProvider value={{ count: ids.length, total, toggleAll }}>
      <div ref={ref}>
        {children}
        <BulkBar count={ids.length} noun="sản phẩm" onClear={() => toggleAll(false)}>
          <button
            type="button"
            onClick={() => {
              setError("");
              setMode("");
              setEditing(true);
            }}
            className={barButton}
          >
            <Pencil /> Sửa giá sỉ / danh mục
          </button>
          <button type="button" onClick={remove} disabled={pending} className={barDanger}>
            <Trash2 /> {pending ? "Đang xóa…" : "Xóa"}
          </button>
        </BulkBar>
      </div>
      {notice}
      <BulkDialog
        open={editing}
        title={`Sửa ${ids.length} sản phẩm đã chọn`}
        description="Ô để trống sẽ giữ nguyên."
        pending={pending}
        error={error}
        onClose={() => setEditing(false)}
        onSubmit={(fd) =>
          startTransition(async () => {
            const result = await bulkUpdateProducts(ids, fd);
            if (result.error) return setError(result.error);
            setEditing(false);
            finish(result);
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Giá sỉ">
            <select name="wholesaleMode" value={mode} onChange={(e) => setMode(e.target.value)} className="field">
              <option value="">— Giữ nguyên —</option>
              <option value="amount">Đặt một mức giá</option>
              <option value="percent">Theo % giá lẻ</option>
              <option value="clear">Xóa giá sỉ</option>
            </select>
          </Field>
          {mode === "amount" || mode === "percent" ? (
            <Field
              label={mode === "amount" ? "Giá sỉ (₫)" : "Bằng bao nhiêu % giá lẻ"}
              hint={mode === "percent" ? "Tính cho từng biến thể, làm tròn 1.000 ₫" : "Áp dụng cho mọi biến thể"}
            >
              <input
                name="wholesaleValue"
                inputMode="decimal"
                required
                placeholder={mode === "amount" ? "VD: 180k" : "VD: 70"}
                className="field num"
              />
            </Field>
          ) : null}
        </div>
        <datalist id="bulk-product-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Danh mục">
            <input name="category" list="bulk-product-categories" placeholder="— Giữ nguyên —" className="field" />
          </Field>
          <Field label="Trạng thái">
            <input name="status" placeholder="— Giữ nguyên —" className="field" />
          </Field>
        </div>
      </BulkDialog>
    </SelectionProvider>
  );
}
