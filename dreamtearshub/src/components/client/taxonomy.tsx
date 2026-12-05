"use client";

import { useRef, useState, useTransition, type KeyboardEvent } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Settings2, Trash2, X } from "lucide-react";
import { Badge, buttonClass } from "@/components/ui";
import { LEVEL_TONES, toneOf, type TaxonomyItem, type TaxonomyKind } from "@/lib/taxonomy";
import { createTaxonomy, deleteTaxonomy, moveLevel, updateTaxonomy, type TaxonomyResult } from "@/app/(app)/koc/taxonomy-actions";

const COPY: Record<TaxonomyKind, { title: string; empty: string; placeholder: string; none: string }> = {
  category: { title: "Phân loại KOC", empty: "Chưa có phân loại nào.", placeholder: "VD: Làm đẹp", none: "Chưa phân loại" },
  level: { title: "Đánh giá của shop", empty: "Chưa có mức đánh giá nào.", placeholder: "VD: KOC mạnh", none: "Chưa đánh giá" },
};

/** Inline add / rename / delete list. Uses no <form>, so it is safe inside another form. */
export function TaxonomyManager({
  kind,
  items: initialItems,
  onChange,
  filterHref,
}: {
  kind: TaxonomyKind;
  items: TaxonomyItem[];
  onChange?: (items: TaxonomyItem[], createdId?: number) => void;
  filterHref?: string;
}) {
  const [items, setItems] = useState(initialItems);
  const [editing, setEditing] = useState<number | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftTone, setDraftTone] = useState("neutral");
  const [newName, setNewName] = useState("");
  const [newTone, setNewTone] = useState("neutral");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const isLevel = kind === "level";

  const run = (task: () => Promise<TaxonomyResult>, after?: () => void) =>
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError("");
      setItems(result.items);
      onChange?.(result.items, result.createdId);
      after?.();
    });

  const add = () => {
    if (!newName.trim()) return;
    run(() => createTaxonomy(kind, newName, newTone), () => setNewName(""));
  };

  const save = (id: number) => run(() => updateTaxonomy(kind, id, draftName, draftTone), () => setEditing(null));

  const onEnter = (action: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      action();
    }
    if (event.key === "Escape" && editing !== null) {
      event.preventDefault();
      event.stopPropagation();
      setEditing(null);
    }
  };

  const toneSelect = (value: string, set: (v: string) => void, label: string) => (
    <select
      value={value}
      onChange={(e) => set(e.target.value)}
      aria-label={label}
      className="field h-10 min-h-10 w-[112px] shrink-0 rounded-full py-0 pr-8 pl-3.5 text-[13px]"
    >
      {LEVEL_TONES.map((t) => (
        <option key={t.value} value={t.value}>{t.label}</option>
      ))}
    </select>
  );

  return (
    <div className={clsx("flex flex-col gap-3", pending && "opacity-70")} aria-busy={pending}>
      {items.length === 0 ? (
        <p className="rounded-sm bg-canvas-soft px-4 py-5 text-sm text-muted">{COPY[kind].empty}</p>
      ) : (
        <ul className="flex flex-col">
          {items.map((item, index) => (
            <li key={item.id} className="flex min-h-12 items-center gap-2 border-t border-hairline-soft py-1.5 first:border-t-0">
              {editing === item.id ? (
                <>
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={onEnter(() => save(item.id))}
                    aria-label="Tên mới"
                    maxLength={60}
                    autoFocus
                    className="field h-10 min-h-10 min-w-0 flex-1 rounded-full px-4 text-sm"
                  />
                  {isLevel ? toneSelect(draftTone, setDraftTone, "Màu nhãn") : null}
                  <button type="button" onClick={() => save(item.id)} disabled={pending} className={buttonClass("primary", "sm", "size-9 px-0")} aria-label="Lưu">
                    <Check />
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className={buttonClass("ghost", "sm", "size-9 px-0")} aria-label="Hủy sửa">
                    <X />
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1">
                    {isLevel ? (
                      <Badge tone={toneOf(item.tone)}>{item.name}</Badge>
                    ) : filterHref ? (
                      <Link href={`${filterHref}${item.id}`} className="truncate font-semibold hover:underline">{item.name}</Link>
                    ) : (
                      <span className="truncate font-semibold">{item.name}</span>
                    )}
                  </span>
                  {filterHref && isLevel ? (
                    <Link href={`${filterHref}${item.id}`} className="num text-xs text-muted hover:text-ink hover:underline">{item.count} KOC</Link>
                  ) : (
                    <span className="num text-xs text-muted">{item.count} KOC</span>
                  )}
                  {isLevel ? (
                    <>
                      <button
                        type="button"
                        disabled={pending || index === 0}
                        onClick={() => run(() => moveLevel(item.id, -1))}
                        className={buttonClass("ghost", "sm", "size-8 px-0")}
                        aria-label={`Đưa ${item.name} lên`}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        type="button"
                        disabled={pending || index === items.length - 1}
                        onClick={() => run(() => moveLevel(item.id, 1))}
                        className={buttonClass("ghost", "sm", "size-8 px-0")}
                        aria-label={`Đưa ${item.name} xuống`}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(item.id);
                      setDraftName(item.name);
                      setDraftTone(toneOf(item.tone));
                      setError("");
                    }}
                    className={buttonClass("ghost", "sm", "size-8 px-0")}
                    aria-label={`Sửa ${item.name}`}
                  >
                    <Pencil />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      const note = item.count > 0 ? ` ${item.count} KOC sẽ chuyển về “${COPY[kind].none}”.` : "";
                      if (window.confirm(`Xóa “${item.name}”?${note}`)) run(() => deleteTaxonomy(kind, item.id));
                    }}
                    className={buttonClass("danger", "sm", "size-8 px-0")}
                    aria-label={`Xóa ${item.name}`}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2 rounded-full bg-canvas-soft p-1">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={onEnter(add)}
          placeholder={COPY[kind].placeholder}
          aria-label={`Tên ${COPY[kind].title.toLowerCase()} mới`}
          maxLength={60}
          className="h-10 min-w-0 flex-1 bg-transparent px-4 text-sm outline-none placeholder:text-faint"
        />
        {isLevel ? toneSelect(newTone, setNewTone, "Màu nhãn mới") : null}
        <button type="button" onClick={add} disabled={pending || !newName.trim()} className={buttonClass("primary", "sm")}>
          <Plus /> Thêm
        </button>
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

/** Select for a KOC form plus a button that opens the add / rename / delete list. */
export function TaxonomySelect({
  kind,
  name,
  label,
  items: initialItems,
  defaultValue,
}: {
  kind: TaxonomyKind;
  name: string;
  label: string;
  items: TaxonomyItem[];
  defaultValue?: number | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState(initialItems);
  const [value, setValue] = useState(defaultValue ? String(defaultValue) : "");
  const selectId = `${name}-${kind}-select`;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={selectId} className="text-xs font-semibold text-ink">{label}</label>
        <button
          type="button"
          onClick={() => dialogRef.current?.showModal()}
          className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink"
        >
          <Settings2 className="size-3.5" aria-hidden /> Sửa danh sách
        </button>
      </div>
      <select id={selectId} name={name} value={value} onChange={(e) => setValue(e.target.value)} className="field">
        <option value="">{COPY[kind].none}</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>

      <dialog
        ref={dialogRef}
        className="m-auto w-[calc(100vw-32px)] max-w-[480px] overflow-visible bg-transparent p-0 backdrop:backdrop-blur-[2px]"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="dialog-panel flex max-h-[calc(100dvh-48px)] flex-col rounded-md bg-canvas shadow-[0_24px_64px_-16px_rgb(20_20_20/0.28)]">
          <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
            <div>
              <h2 className="text-title font-semibold">{COPY[kind].title}</h2>
              <p className="mt-1 text-sm text-muted">Thay đổi áp dụng ngay cho mọi KOC.</p>
            </div>
            <button type="button" onClick={() => dialogRef.current?.close()} className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")} aria-label="Đóng">
              <X />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto px-6 pb-6">
            <TaxonomyManager
              kind={kind}
              items={items}
              onChange={(next, createdId) => {
                setItems(next);
                if (createdId) setValue(String(createdId));
                else if (value && !next.some((i) => String(i.id) === value)) setValue("");
              }}
            />
          </div>
        </div>
      </dialog>
    </div>
  );
}
