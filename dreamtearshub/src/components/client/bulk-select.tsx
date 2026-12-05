"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import clsx from "clsx";
import { buttonClass } from "@/components/ui";

export type BulkResult = { ok?: string; error?: string };

const barBase = clsx(
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold whitespace-nowrap text-white",
  "transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0",
);
export const barButton = clsx(barBase, "hover:bg-white/12");
export const barDanger = clsx(barBase, "bg-danger hover:bg-danger/85");
export const barSelect = clsx(
  "h-8 cursor-pointer rounded-full border-0 bg-white/12 pr-8 pl-3 text-sm font-semibold text-white outline-none",
  "transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-40 [&>option]:text-ink",
);

/** Tracks checked `<input type="checkbox" name={name}>` rows inside a server-rendered container. */
export function useBulkSelection(ref: RefObject<HTMLElement | null>, name: string) {
  const [ids, setIds] = useState<number[]>([]);
  const [total, setTotal] = useState(0);

  const boxes = useCallback(
    () => [...(ref.current?.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`) ?? [])],
    [ref, name],
  );
  const read = useCallback(() => {
    const all = boxes();
    const next = all.filter((b) => b.checked).map((b) => Number(b.value));
    setTotal(all.length);
    setIds((prev) => (prev.length === next.length && prev.every((id, i) => id === next[i]) ? prev : next));
  }, [boxes]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    read();
    root.addEventListener("change", read);
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      root.removeEventListener("change", read);
      observer.disconnect();
    };
  }, [ref, read]);

  const toggleAll = useCallback(
    (checked: boolean) => {
      for (const box of boxes()) box.checked = checked;
      read();
    },
    [boxes, read],
  );

  return { ids, total, toggleAll };
}

type Selection = { count: number; total: number; toggleAll: (checked: boolean) => void };
const SelectionContext = createContext<Selection>({ count: 0, total: 0, toggleAll: () => {} });
export const SelectionProvider = SelectionContext.Provider;

export function SelectAllCheckbox({ label = "Chọn tất cả trên trang" }: { label?: string }) {
  const { count, total, toggleAll } = useContext(SelectionContext);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && count < total;
  }, [count, total]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={total > 0 && count === total}
      onChange={(e) => toggleAll(e.target.checked)}
      aria-label={label}
      className="size-4 accent-ink"
    />
  );
}

export function BulkBar({ count, noun, onClear, children }: { count: number; noun: string; onClear: () => void; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="sticky bottom-4 z-20 mt-4 flex justify-center">
      <div
        role="toolbar"
        aria-label={`Thao tác với ${noun} đã chọn`}
        className="flex flex-wrap items-center gap-2 rounded-full bg-ink py-2 pr-2 pl-5 text-sm text-white shadow-[0_16px_40px_-12px_rgb(20_20_20/0.45)]"
      >
        <span className="mr-2 font-semibold tabular-nums">
          Đã chọn {count} {noun}
        </span>
        {children}
        <button type="button" onClick={onClear} aria-label="Bỏ chọn tất cả" title="Bỏ chọn" className={clsx(barButton, "size-8 px-0")}>
          <X />
        </button>
      </div>
    </div>
  );
}

export function useBulkNotice() {
  const [notice, setNotice] = useState<BulkResult | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const node = notice ? (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4">
      <p
        role={notice.error ? "alert" : "status"}
        className={clsx(
          "pointer-events-auto rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-lg",
          notice.error ? "bg-danger" : "bg-ink",
        )}
      >
        {notice.error ?? notice.ok}
      </p>
    </div>
  ) : null;
  return [node, setNotice] as const;
}

/** Modal shell for a bulk edit form. Must be rendered outside any other `<form>`. */
export function BulkDialog({
  open,
  title,
  description,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  pending: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (fd: FormData) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-48px)] w-[calc(100vw-32px)] max-w-[600px] overflow-y-auto bg-transparent p-0 text-left backdrop:backdrop-blur-[2px]"
    >
      <form
        key={String(open)}
        className="dialog-panel flex flex-col gap-4 rounded-md bg-canvas px-7 pt-6 pb-6 shadow-[0_24px_64px_-16px_rgb(20_20_20/0.28)]"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-title font-semibold">{title}</h2>
            {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
          </div>
          <button type="button" onClick={onClose} className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")} aria-label="Đóng">
            <X />
          </button>
        </div>
        {children}
        {error ? <p role="alert" className="rounded-sm bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass("outline")} onClick={onClose} disabled={pending}>
            Hủy
          </button>
          <button type="submit" className={buttonClass("primary")} disabled={pending} aria-busy={pending}>
            {pending ? "Đang lưu…" : "Áp dụng"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
