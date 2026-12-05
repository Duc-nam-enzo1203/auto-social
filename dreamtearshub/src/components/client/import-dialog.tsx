"use client";

import { useActionState, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Download, FileSpreadsheet, Upload, X } from "lucide-react";
import clsx from "clsx";
import { buttonClass } from "@/components/ui";
import { emptyImportState, type ImportState } from "@/lib/import/types";

type Action = (state: ImportState, formData: FormData) => Promise<ImportState>;

const MAX_BYTES = 5 * 1024 * 1024;

function ImportButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass("primary")}>
      {pending ? "Đang nhập…" : "Nhập dữ liệu"}
    </button>
  );
}

function Summary({ state }: { state: ImportState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-sm bg-danger-soft px-4 py-3 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  if (!state.ok) return null;

  const stats = [
    { label: "Thêm mới", value: state.created, tone: "text-success" },
    { label: "Cập nhật", value: state.updated, tone: "text-ink" },
    { label: "Bỏ qua (đã có)", value: state.skipped, tone: "text-muted" },
    { label: "Lỗi", value: state.failed, tone: state.failed ? "text-danger" : "text-muted" },
  ];

  return (
    <div role="status" className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-hairline-soft bg-hairline-soft sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="bg-canvas px-3 py-2.5">
            <div className={clsx("text-lg font-semibold tabular-nums", s.tone)}>{s.value}</div>
            <div className="text-xs text-muted">{s.label}</div>
          </div>
        ))}
      </div>
      {state.errors.length > 0 ? (
        <div className="rounded-sm border border-danger/25">
          <p className="border-b border-danger/15 bg-danger-soft px-3 py-2 text-xs font-semibold text-danger">
            Các dòng chưa nhập được — sửa trong file rồi nhập lại
          </p>
          <ul className="max-h-48 divide-y divide-hairline-soft overflow-y-auto text-sm">
            {state.errors.map((e) => (
              <li key={e.row} className="flex gap-3 px-3 py-2">
                <span className="w-14 shrink-0 text-muted tabular-nums">Dòng {e.row}</span>
                <span className="min-w-0">{e.message}</span>
              </li>
            ))}
          </ul>
          {state.failed > state.errors.length ? (
            <p className="px-3 py-2 text-xs text-muted">… và {state.failed - state.errors.length} dòng lỗi khác.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type Mode = "skip" | "update";

function ImportForm({
  action,
  templateHref,
  note,
  defaultMode,
  onClose,
}: {
  action: Action;
  templateHref: string;
  note?: string;
  defaultMode: Mode;
  onClose: () => void;
}) {
  const [state, formAction] = useActionState(action, emptyImportState);
  const [fileName, setFileName] = useState("");
  const [clientError, setClientError] = useState("");
  const [seenAt, setSeenAt] = useState(state.at);
  const formRef = useRef<HTMLFormElement>(null);

  if (state.at !== seenAt) {
    setSeenAt(state.at);
    setFileName("");
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        const file = (event.currentTarget.elements.namedItem("file") as HTMLInputElement).files?.[0];
        const error = !file ? "Chọn file Excel cần nhập." : file.size > MAX_BYTES ? "File quá lớn (tối đa 5 MB)." : "";
        setClientError(error);
        if (error) event.preventDefault();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-7 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm bg-canvas-soft px-4 py-3">
          <p className="text-sm">
            <span className="font-semibold">Bước 1.</span> Tải file mẫu, điền dữ liệu vào sheet “Dữ liệu”.
          </p>
          <a href={templateHref} className={buttonClass("outline", "sm")} download>
            <Download /> File mẫu
          </a>
          {note ? <p className="w-full text-xs text-muted">{note}</p> : null}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm">
            <span className="font-semibold">Bước 2.</span> Chọn file đã điền (.xlsx, tối đa 5 MB).
          </p>
          <label
            className={clsx(
              "flex cursor-pointer items-center gap-3 rounded-sm border border-dashed px-4 py-4 transition-colors",
              "focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/10 hover:border-ink",
              fileName ? "border-ink bg-canvas" : "border-hairline bg-canvas",
            )}
          >
            <FileSpreadsheet className="size-6 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{fileName || "Bấm để chọn file Excel"}</span>
              <span className="block text-xs text-muted">{fileName ? "Bấm để đổi file khác" : "Có thể dùng lại file Xuất Excel"}</span>
            </span>
            <input
              type="file"
              name="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(event) => {
                setFileName(event.target.files?.[0]?.name ?? "");
                setClientError("");
              }}
            />
          </label>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm">
            <span className="font-semibold">Bước 3.</span> Nếu dòng đã có trong danh sách
          </legend>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="radio" name="mode" value="skip" defaultChecked={defaultMode === "skip"} className="mt-0.5 size-4 accent-ink" />
            <span>Bỏ qua, giữ nguyên dữ liệu đang có</span>
          </label>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="radio" name="mode" value="update" defaultChecked={defaultMode === "update"} className="mt-0.5 size-4 accent-ink" />
            <span>
              Cập nhật theo file <span className="text-muted">(ô để trống sẽ giữ dữ liệu cũ)</span>
            </span>
          </label>
        </fieldset>
      </div>

      <div className="flex flex-col gap-3 px-7 pt-4 pb-6">
        {clientError ? (
          <p role="alert" className="rounded-sm bg-danger-soft px-4 py-3 text-sm text-danger">
            {clientError}
          </p>
        ) : (
          <Summary key={state.at} state={state} />
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass("outline")} onClick={onClose}>
            {state.ok ? "Xong" : "Hủy"}
          </button>
          <ImportButton />
        </div>
      </div>
    </form>
  );
}

export function ImportDialog({
  title,
  action,
  templateHref,
  note,
  defaultMode = "skip",
}: {
  title: string;
  action: Action;
  templateHref: string;
  note?: string;
  defaultMode?: Mode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState(0);
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button
        type="button"
        className={buttonClass("outline")}
        onClick={() => {
          setSession((s) => s + 1);
          dialogRef.current?.showModal();
        }}
      >
        <Upload /> Nhập Excel
      </button>
      <dialog
        ref={dialogRef}
        className="m-auto max-h-[calc(100dvh-48px)] w-[calc(100vw-32px)] max-w-[560px] overflow-visible bg-transparent p-0 backdrop:backdrop-blur-[2px]"
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
      >
        <div className="dialog-panel flex max-h-[calc(100dvh-48px)] flex-col rounded-md bg-canvas shadow-[0_24px_64px_-16px_rgb(20_20_20/0.28)]">
          <div className="flex items-start justify-between gap-4 px-7 pt-6 pb-4">
            <div>
              <h2 className="text-title font-semibold">{title}</h2>
              <p className="mt-1 text-sm text-muted">Thêm hàng loạt từ file Excel theo mẫu.</p>
            </div>
            <button type="button" onClick={close} className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")} aria-label="Đóng">
              <X />
            </button>
          </div>
          {session > 0 ? <ImportForm key={session} action={action} templateHref={templateHref} note={note} defaultMode={defaultMode} onClose={close} /> : null}
        </div>
      </dialog>
    </>
  );
}
