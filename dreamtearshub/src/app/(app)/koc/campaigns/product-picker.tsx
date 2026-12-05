"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

export type PickerProduct = { id: string; name: string };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

export function ProductPicker({ products, selected }: { products: PickerProduct[]; selected: string[] }) {
  const [checked, setChecked] = useState(() => new Set(selected));
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const list = words.length ? products.filter((p) => words.every((w) => p.id.includes(w) || fold(p.name).includes(w))) : products;
    return [...list].sort((a, b) => Number(checked.has(b.id)) - Number(checked.has(a.id)));
    // Re-sorting on every tick would make rows jump under the cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, query]);

  if (products.length === 0) {
    return (
      <p className="rounded-sm bg-canvas-soft px-3 py-2.5 text-xs text-muted">
        Chưa có danh mục sản phẩm TikTok. Nhập báo cáo video TikTok một lần, danh sách sản phẩm sẽ tự có để chọn.
      </p>
    );
  }

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-1.5">
      {[...checked].map((id) => (
        <input key={id} type="hidden" name="tiktokProductIds" value={id} />
      ))}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder="Tìm theo tên, mã SP hoặc ID sản phẩm"
          className="field pl-9"
          aria-label="Tìm sản phẩm TikTok"
        />
      </div>
      <div className="max-h-[220px] overflow-y-auto rounded-sm border border-hairline-soft">
        {visible.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted">Không tìm thấy sản phẩm.</p>
        ) : (
          visible.slice(0, 200).map((p) => (
            <label key={p.id} className="flex cursor-pointer items-start gap-3 border-t border-hairline-soft px-3 py-2 first:border-t-0 hover:bg-canvas-soft">
              <input type="checkbox" checked={checked.has(p.id)} onChange={() => toggle(p.id)} className="mt-0.5 size-4 shrink-0 accent-ink" />
              <span className="min-w-0">
                <span className="line-clamp-2 text-sm">{p.name}</span>
                <span className="num block text-xs text-muted">ID {p.id}</span>
              </span>
            </label>
          ))
        )}
      </div>
      <p className="text-xs text-muted">
        Đã chọn {checked.size} sản phẩm. {checked.size === 0 ? "Không chọn thì mọi video gắn giỏ của KOC sau ngày gửi mẫu đều được tính." : "Chỉ video gắn giỏ một trong các sản phẩm này mới được tính."}
      </p>
    </div>
  );
}
