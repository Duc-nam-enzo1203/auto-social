"use client";

import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/forms";
import { FormMessage, SubmitButton } from "@/components/client/modal-form";
import { buttonClass } from "@/components/ui";

type Variant = { id: number | null; key: number; name: string; sellerSku: string; price: string; wholesalePrice: string; stock: string; sold: number };

const nf = new Intl.NumberFormat("vi-VN");
const digits = (v: string) => v.replace(/[^\d]/g, "");
const money = (v: string) => (digits(v) ? nf.format(Number(digits(v))) : "");

export function VariantEditor({
  action,
  variants,
  productWholesale,
}: {
  action: (state: ActionState, fd: FormData) => Promise<ActionState>;
  variants: { id: number; name: string; sellerSku: string | null; price: number; wholesalePrice: number | null; stock: number; sold: number }[];
  productWholesale: number | null;
}) {
  const [state, formAction] = useActionState(action, {});
  const [rows, setRows] = useState<Variant[]>(() =>
    variants.map((v) => ({
      id: v.id,
      key: v.id,
      name: v.name,
      sellerSku: v.sellerSku ?? "",
      price: v.price ? nf.format(v.price) : "",
      wholesalePrice: v.wholesalePrice !== null ? nf.format(v.wholesalePrice) : "",
      stock: String(v.stock),
      sold: v.sold,
    })),
  );

  const update = (key: number, patch: Partial<Variant>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const payload = JSON.stringify(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      sellerSku: r.sellerSku,
      price: Number(digits(r.price)) || 0,
      wholesalePrice: digits(r.wholesalePrice) ? Number(digits(r.wholesalePrice)) : null,
      stock: Number(digits(r.stock)) || 0,
    })),
  );
  const placeholder = productWholesale ? nf.format(productWholesale) : "Chưa có";

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="variants" value={payload} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold text-muted">
              <th className="px-1 pb-2 font-semibold">Biến thể</th>
              <th className="w-36 px-1 pb-2 font-semibold">SKU người bán</th>
              <th className="w-32 px-1 pb-2 text-right font-semibold">Giá lẻ (₫)</th>
              <th className="w-32 px-1 pb-2 text-right font-semibold">Giá sỉ (₫)</th>
              <th className="w-24 px-1 pb-2 text-right font-semibold">Tồn kho</th>
              <th className="w-20 px-1 pb-2 text-right font-semibold">Đã bán</th>
              <th className="w-11 pb-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="p-1">
                  <input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} placeholder="Mặc định" aria-label="Tên biến thể" className="field h-10 min-h-10" />
                </td>
                <td className="p-1">
                  <input value={r.sellerSku} onChange={(e) => update(r.key, { sellerSku: e.target.value })} aria-label="SKU người bán" className="field h-10 min-h-10" />
                </td>
                <td className="p-1">
                  <input value={r.price} onChange={(e) => update(r.key, { price: money(e.target.value) })} inputMode="numeric" placeholder="0" aria-label="Giá lẻ" className="field num h-10 min-h-10 text-right" />
                </td>
                <td className="p-1">
                  <input
                    value={r.wholesalePrice}
                    onChange={(e) => update(r.key, { wholesalePrice: money(e.target.value) })}
                    inputMode="numeric"
                    placeholder={placeholder}
                    title="Để trống để dùng giá sỉ chung của sản phẩm"
                    aria-label="Giá sỉ riêng"
                    className="field num h-10 min-h-10 text-right"
                  />
                </td>
                <td className="p-1">
                  <input value={r.stock} onChange={(e) => update(r.key, { stock: digits(e.target.value) })} inputMode="numeric" aria-label="Tồn kho" className="field num h-10 min-h-10 text-right" />
                </td>
                <td className="num p-1 text-right text-muted">{nf.format(r.sold)}</td>
                <td className="p-1">
                  <button
                    type="button"
                    aria-label="Xóa biến thể"
                    disabled={rows.length === 1}
                    onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                    className={buttonClass("ghost", "sm", "size-10 px-0 text-muted")}
                  >
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Ô giá sỉ để trống sẽ dùng giá sỉ chung ({placeholder === "Chưa có" ? "chưa đặt" : `${placeholder} ₫`}).</p>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            setRows((list) => [
              ...list,
              { id: null, key: Date.now(), name: "", sellerSku: "", price: list.at(-1)?.price ?? "", wholesalePrice: "", stock: "0", sold: 0 },
            ])
          }
          className={buttonClass("soft")}
        >
          <Plus /> Thêm biến thể
        </button>
        <SubmitButton>Lưu biến thể</SubmitButton>
      </div>
    </form>
  );
}
