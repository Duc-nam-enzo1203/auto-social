"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { KocAvatar } from "@/components/ui";

export type ChecklistKoc = { id: number; nickname: string; avatar: string | null; subtitle: string; meta: string };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

export function KocChecklist({ kocs }: { kocs: ChecklistKoc[] }) {
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return kocs;
    return kocs.filter((k) => {
      const text = fold(`${k.nickname} ${k.subtitle}`);
      return words.every((w) => text.includes(w));
    });
  }, [kocs, query]);

  const allVisible = visible.length > 0 && visible.every((k) => checked.has(k.id));
  const someVisible = visible.some((k) => checked.has(k.id));

  const toggle = (id: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleVisible = () =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const k of visible) {
        if (allVisible) next.delete(k.id);
        else next.add(k.id);
      }
      return next;
    });

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-xs font-semibold">
        KOC ({kocs.length}){checked.size ? <span className="font-normal text-muted"> · đã chọn {checked.size}</span> : null}
      </legend>
      {[...checked].map((id) => (
        <input key={id} type="hidden" name="kocIds" value={id} />
      ))}
      {kocs.length > 6 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            placeholder="Tìm tên hoặc @kênh"
            aria-label="Tìm KOC"
            className="field pl-9"
          />
        </div>
      ) : null}
      <div className="max-h-[320px] overflow-y-auto rounded-sm border border-hairline-soft">
        <label className="sticky top-0 z-10 flex cursor-pointer items-center gap-3 bg-canvas-soft px-3 py-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={allVisible}
            ref={(el) => {
              if (el) el.indeterminate = someVisible && !allVisible;
            }}
            onChange={toggleVisible}
            disabled={visible.length === 0}
            className="size-4 accent-ink"
          />
          {query ? `Chọn tất cả ${visible.length} KOC đang lọc` : `Chọn tất cả ${kocs.length} KOC`}
        </label>
        {visible.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted">Không tìm thấy KOC.</p>
        ) : (
          visible.map((k) => (
            <label key={k.id} className="flex cursor-pointer items-center gap-3 border-t border-hairline-soft px-3 py-2 hover:bg-canvas-soft">
              <input type="checkbox" checked={checked.has(k.id)} onChange={() => toggle(k.id)} className="size-4 accent-ink" />
              <KocAvatar src={k.avatar} name={k.nickname} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{k.nickname}</span>
                <span className="block truncate text-xs text-muted">{k.subtitle}</span>
              </span>
              <span className="num text-xs text-muted">{k.meta}</span>
            </label>
          ))
        )}
      </div>
    </fieldset>
  );
}
