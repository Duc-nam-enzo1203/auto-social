"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

type Row = { key: number; name: string; min: string; percent: string };

export function TierEditor({ initial }: { initial: { name: string; minPoints: number; discountPercent: number }[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    initial.length
      ? initial.map((t, i) => ({ key: i, name: t.name, min: String(t.minPoints), percent: String(t.discountPercent) }))
      : [{ key: 0, name: "", min: "", percent: "" }],
  );
  const [nextKey, setNextKey] = useState(rows.length);

  const update = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_130px_110px_32px] gap-2 text-xs font-semibold text-muted">
        <span>Tên hạng</span>
        <span>Từ bao nhiêu điểm</span>
        <span>Giảm giá (%)</span>
        <span />
      </div>
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_130px_110px_32px] items-center gap-2">
          <input name="tierName" value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} placeholder="VD: Bạc" aria-label="Tên hạng" className="field" />
          <input name="tierMin" value={r.min} onChange={(e) => update(r.key, { min: e.target.value })} inputMode="numeric" placeholder="VD: 100" aria-label="Điểm tối thiểu" className="field num" />
          <input name="tierPercent" value={r.percent} onChange={(e) => update(r.key, { percent: e.target.value })} inputMode="decimal" placeholder="VD: 5" aria-label="Phần trăm giảm" className="field num" />
          <button
            type="button"
            onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
            aria-label="Xóa hạng"
            className="grid size-8 place-items-center rounded-full text-muted hover:bg-canvas-soft hover:text-danger [&>svg]:size-4"
          >
            <X />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          onClick={() => {
            setRows((all) => [...all, { key: nextKey, name: "", min: "", percent: "" }]);
            setNextKey((k) => k + 1);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline [&>svg]:size-4"
        >
          <Plus /> Thêm hạng
        </button>
      </div>
    </div>
  );
}
