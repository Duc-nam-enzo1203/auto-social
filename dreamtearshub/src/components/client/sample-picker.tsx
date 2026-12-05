"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui";

export type SampleOption = { productId: number; variantId: number | null; label: string; hint: string | null; value: number };
export type SampleValue = { productId: number | null; variantId: number | null; label: string; quantity: number; unitValue: number };

const DATALIST_ID = "sample-catalog";
const nf = new Intl.NumberFormat("vi-VN");
const digits = (v: string) => v.replace(/[^\d]/g, "");

const CatalogContext = createContext<Map<string, SampleOption> | null>(null);

/** Renders the product datalist once for every picker below it. */
export function SampleCatalogProvider({ items, children }: { items: SampleOption[]; children: ReactNode }) {
  const byLabel = useMemo(() => new Map(items.map((i) => [i.label, i])), [items]);
  return (
    <CatalogContext.Provider value={byLabel}>
      <datalist id={DATALIST_ID}>
        {items.map((i) => (
          <option key={`${i.productId}:${i.variantId ?? ""}`} value={i.label} label={[i.hint, i.value ? `${nf.format(i.value)} ₫` : null].filter(Boolean).join(" · ")} />
        ))}
      </datalist>
      {children}
    </CatalogContext.Provider>
  );
}

type Row = { key: number; productId: number | null; variantId: number | null; label: string; quantity: string; value: string };

const toRow = (s: SampleValue, key: number): Row => ({
  key,
  productId: s.productId,
  variantId: s.variantId,
  label: s.label,
  quantity: String(s.quantity),
  value: s.unitValue ? nf.format(s.unitValue) : "",
});

/** Long TikTok names hide the variant at the end of the input, so repeat it below. */
function PickedHint({ row, option }: { row: Row; option?: SampleOption }) {
  if (!row.label) return null;
  let text = "Không có trong danh sách sản phẩm, nhập giá trị tay.";
  if (row.productId && option) {
    const variant = option.variantId ? row.label.split(" · ").at(-1) : "Cả sản phẩm, chưa chọn size/màu";
    text = [variant, option.hint].filter(Boolean).join(" · ");
  } else if (row.productId) {
    text = "Sản phẩm trong danh sách";
  }
  return <p className="mt-0.5 truncate px-1 text-xs text-muted" title={row.label}>{text}</p>;
}

/** Editable list of sample products with quantity and unit value; posts JSON in a hidden input. */
export function SamplePicker({ name = "samples", initial = [] }: { name?: string; initial?: SampleValue[] }) {
  const catalog = useContext(CatalogContext);
  const [rows, setRows] = useState<Row[]>(() => (initial.length ? initial.map(toRow) : [toRow({ productId: null, variantId: null, label: "", quantity: 1, unitValue: 0 }, 0)]));

  const update = (key: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const pick = (row: Row, label: string) => {
    const option = catalog?.get(label);
    if (option) {
      update(row.key, { label, productId: option.productId, variantId: option.variantId, value: option.value ? nf.format(option.value) : row.value });
    } else {
      update(row.key, { label, ...(row.productId ? { productId: null, variantId: null } : {}) });
    }
  };

  const payload = JSON.stringify(
    rows
      .filter((r) => r.label.trim())
      .map((r) => ({
        productId: r.productId,
        variantId: r.variantId,
        label: r.label.trim(),
        quantity: Number(r.quantity) || 1,
        unitValue: Number(digits(r.value)) || 0,
      })),
  );
  const total = rows.reduce((s, r) => s + (Number(r.quantity) || 0) * (Number(digits(r.value)) || 0), 0);

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={payload} />
      <div className="hidden grid-cols-[minmax(0,1fr)_64px_112px_36px] gap-2 px-1 text-xs font-semibold text-muted sm:grid">
        <span>Sản phẩm / biến thể</span>
        <span>SL</span>
        <span>Giá trị (₫)</span>
        <span />
      </div>
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_64px_112px_36px] items-start gap-2">
          <div className="min-w-0">
            <input
              value={r.label}
              list={DATALIST_ID}
              onChange={(e) => pick(r, e.target.value)}
              placeholder={catalog?.size ? "Gõ tên hoặc SKU để chọn" : "Tên sản phẩm"}
              aria-label="Sản phẩm mẫu"
              className="field h-10 min-h-10 w-full"
            />
            <PickedHint row={r} option={catalog?.get(r.label)} />
          </div>
          <input
            value={r.quantity}
            onChange={(e) => update(r.key, { quantity: digits(e.target.value) })}
            inputMode="numeric"
            aria-label="Số lượng"
            className="field num h-10 min-h-10 px-3 text-right"
          />
          <input
            value={r.value}
            onChange={(e) => update(r.key, { value: digits(e.target.value) ? nf.format(Number(digits(e.target.value))) : "" })}
            inputMode="numeric"
            placeholder="0"
            aria-label="Giá trị mỗi cái"
            className="field num h-10 min-h-10 px-3 text-right"
          />
          <button
            type="button"
            aria-label="Bỏ sản phẩm này"
            onClick={() => setRows((list) => (list.length > 1 ? list.filter((x) => x.key !== r.key) : [toRow({ productId: null, variantId: null, label: "", quantity: 1, unitValue: 0 }, Date.now())]))}
            className={buttonClass("ghost", "sm", "size-9 px-0 text-muted")}
          >
            <X />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setRows((list) => [...list, toRow({ productId: null, variantId: null, label: "", quantity: 1, unitValue: 0 }, Date.now())])}
          className={buttonClass("soft", "sm")}
        >
          <Plus /> Thêm sản phẩm
        </button>
        {total > 0 ? <span className="num text-sm text-muted">Tổng giá trị mẫu: <span className="font-semibold text-ink">{nf.format(total)} ₫</span></span> : null}
      </div>
      {catalog && catalog.size === 0 ? (
        <p className="text-xs text-muted">
          Chưa có danh sách sản phẩm. <Link href="/products" className="font-semibold underline">Nhập sản phẩm</Link> để chọn nhanh và tự điền giá trị.
        </p>
      ) : null}
    </div>
  );
}
