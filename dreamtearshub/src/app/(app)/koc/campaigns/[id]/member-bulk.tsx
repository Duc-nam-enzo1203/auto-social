"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Pencil, UserMinus } from "lucide-react";
import { Field } from "@/components/ui";
import {
  BulkBar,
  BulkDialog,
  SelectionProvider,
  barButton,
  barDanger,
  barSelect,
  useBulkNotice,
  useBulkSelection,
  type BulkResult,
} from "@/components/client/bulk-select";
import { SamplePicker } from "@/components/client/sample-picker";
import { memberStatus } from "@/lib/labels";
import { bulkRemoveMembers, bulkUpdateMembers } from "../../actions";

export function MemberBulk({ campaignId, children }: { campaignId: number; children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { ids, total, toggleAll } = useBulkSelection(rootRef, "memberIds");
  const [notice, setNotice] = useBulkNotice();
  const [editing, setEditing] = useState(false);
  const [sampleMode, setSampleMode] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const finish = (result: BulkResult) => {
    setNotice(result);
    if (result.ok) toggleAll(false);
  };

  const setStatus = (status: string) => {
    if (!status) return;
    const fd = new FormData();
    fd.set("status", status);
    startTransition(async () => finish(await bulkUpdateMembers(campaignId, ids, fd)));
  };

  const remove = () => {
    if (!window.confirm(`Gỡ ${ids.length} KOC khỏi chiến dịch này?\nTiến độ, hàng mẫu, chi phí của họ trong chiến dịch sẽ bị xóa.`)) return;
    startTransition(async () => finish(await bulkRemoveMembers(campaignId, ids)));
  };

  return (
    <SelectionProvider value={{ count: ids.length, total, toggleAll }}>
      <div ref={rootRef}>
        {children}
        <BulkBar count={ids.length} noun="KOC" onClear={() => toggleAll(false)}>
          <select
            value=""
            onChange={(e) => setStatus(e.target.value)}
            disabled={pending}
            aria-label="Đổi tiến độ cho KOC đã chọn"
            className={barSelect}
          >
            <option value="">{pending ? "Đang lưu…" : "Đổi tiến độ…"}</option>
            {Object.entries(memberStatus).map(([value, v]) => (
              <option key={value} value={value}>{v.label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setError("");
              setSampleMode("");
              setEditing(true);
            }}
            className={barButton}
          >
            <Pencil /> Sửa hàng loạt
          </button>
          <button type="button" onClick={remove} disabled={pending} className={barDanger}>
            <UserMinus /> Gỡ khỏi chiến dịch
          </button>
        </BulkBar>
      </div>
      {notice}
      <BulkDialog
        open={editing}
        title={`Sửa ${ids.length} KOC đã chọn`}
        description="Chỉ những mục bạn điền/chọn mới được thay đổi, còn lại giữ nguyên."
        pending={pending}
        error={error}
        onClose={() => setEditing(false)}
        onSubmit={(fd) =>
          startTransition(async () => {
            const result = await bulkUpdateMembers(campaignId, ids, fd);
            if (result.error) return setError(result.error);
            setEditing(false);
            finish(result);
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tiến độ">
            <select name="status" defaultValue="" className="field">
              <option value="">— Giữ nguyên —</option>
              {Object.entries(memberStatus).map(([value, v]) => (
                <option key={value} value={value}>{v.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Ngày gửi mẫu" hint="Để trống: giữ nguyên. Chọn “Đã gửi mẫu” mà chưa có ngày thì lấy hôm nay.">
            <input name="sampleSentAt" type="date" className="field" />
          </Field>
        </div>
        <Field label="Sản phẩm mẫu">
          <select name="sampleMode" value={sampleMode} onChange={(e) => setSampleMode(e.target.value)} className="field">
            <option value="">— Giữ nguyên —</option>
            <option value="replace">Thay bằng danh sách dưới đây</option>
            <option value="append">Thêm vào sản phẩm đã gán</option>
            <option value="clear">Xóa sản phẩm đã gán</option>
          </select>
        </Field>
        {sampleMode === "replace" || sampleMode === "append" ? (
          <>
            <SamplePicker />
            <p className="-mt-2 text-xs text-muted">
              Mỗi KOC đã chọn nhận đủ danh sách này. Size khác nhau thì chọn nhóm KOC cùng size, hoặc sửa từng KOC sau.
            </p>
          </>
        ) : null}
      </BulkDialog>
    </SelectionProvider>
  );
}
