"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, FileSpreadsheet, LoaderCircle, Upload, X } from "lucide-react";
import clsx from "clsx";
import { buttonClass } from "@/components/ui";

const MAX_BYTES = 60 * 1024 * 1024;

type Result = {
  periodStart: string;
  periodEnd: string;
  total: number;
  kocs: number;
  videos: number;
  products: number;
  members: number;
  replaced: number;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const num = (n: number) => n.toLocaleString("vi-VN");

function ResultView({ result, onAgain, onClose }: { result: Result; onAgain: () => void; onClose: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-7 pb-2">
        <div role="status" className="flex items-start gap-3 rounded-sm bg-success-soft px-4 py-3 text-success">
          <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">Đã nhập xong báo cáo</p>
            <p className="mt-0.5">
              Kỳ {day(result.periodStart)} – {day(result.periodEnd)} · {num(result.total)} video trong file
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-sm border border-hairline-soft bg-hairline-soft">
          {[
            { label: "KOC khớp danh sách", value: result.kocs },
            { label: "Video đã lưu", value: result.videos },
            { label: "Thành viên chiến dịch cập nhật", value: result.members },
          ].map((s) => (
            <div key={s.label} className="bg-canvas px-3 py-2.5">
              <div className="text-lg font-semibold tabular-nums">{num(s.value)}</div>
              <div className="text-xs text-muted">{s.label}</div>
            </div>
          ))}
        </div>
        {result.kocs === 0 ? (
          <p className="rounded-sm bg-warning-soft px-4 py-3 text-sm text-warning">
            Không có nhà sáng tạo nào trong file trùng với danh sách KOC TikTok của bạn. Hãy thêm KOC (đúng ID kênh TikTok) rồi nhập lại file này.
          </p>
        ) : result.members === 0 ? (
          <p className="rounded-sm bg-warning-soft px-4 py-3 text-sm text-warning">
            Video đã được lưu nhưng chưa khớp KOC nào trong chiến dịch. Một video chỉ được tính khi KOC nằm trong chiến dịch, video đăng từ
            ngày gửi mẫu (hoặc ngày bắt đầu chiến dịch nếu chưa ghi ngày gửi) và gắn đúng sản phẩm đã chọn. Cập nhật ngày gửi mẫu hoặc sản
            phẩm, app sẽ tự tính lại, không cần nhập lại file.
          </p>
        ) : null}
        <p className="text-xs text-muted">
          Danh mục sản phẩm TikTok: {num(result.products)} sản phẩm.
          {result.replaced ? ` Kỳ này đã nhập trước đó, số liệu cũ của ${num(result.replaced)} video được thay bằng số mới.` : ""}
        </p>
      </div>
      <div className="flex justify-end gap-2 px-7 pt-4 pb-6">
        <button type="button" className={buttonClass("outline")} onClick={onAgain}>
          Nhập file khác
        </button>
        <button type="button" className={buttonClass("primary")} onClick={onClose}>
          Xong
        </button>
      </div>
    </div>
  );
}

function ReportForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  if (result) return <ResultView result={result} onAgain={() => setResult(null)} onClose={onClose} />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file) return setError("Chọn file báo cáo đã xuất từ Seller Center.");
    if (file.size > MAX_BYTES) return setError("File quá lớn (tối đa 60 MB). Hãy xuất khoảng ngày ngắn hơn.");
    setPending(true);
    setElapsed(0);
    setError("");
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    try {
      const response = await fetch("/api/tiktok-report", { method: "POST", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
      const data = await response.json().catch(() => ({ error: "Máy chủ không phản hồi đúng. Thử lại sau." }));
      if (!response.ok) setError(data.error ?? "Không nhập được báo cáo.");
      else {
        setResult(data as Result);
        setFile(null);
        router.refresh();
      }
    } catch {
      setError("Mất kết nối khi tải file lên. Thử lại.");
    } finally {
      clearInterval(timer);
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-7 pb-2">
        <div className="rounded-sm bg-canvas-soft px-4 py-3 text-sm">
          <p className="font-semibold">Lấy file ở TikTok Seller Center</p>
          <p className="mt-1 text-ink-soft">
            Số liệu phân tích → Phân tích LIVE &amp; video → Video → Chi tiết → Tài khoản liên kết → chọn khoảng ngày → Xuất.
          </p>
          <p className="mt-2 text-xs text-muted">
            Nên xuất theo tuần, các tuần nối tiếp nhau. Nhập lại cùng khoảng ngày sẽ ghi đè, không bị cộng trùng.
          </p>
        </div>

        <label
          className={clsx(
            "flex cursor-pointer items-center gap-3 rounded-sm border border-dashed px-4 py-4 transition-colors",
            "focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/10 hover:border-ink",
            file ? "border-ink" : "border-hairline",
          )}
        >
          <FileSpreadsheet className="size-6 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{file?.name || "Bấm để chọn file “Video Performance List…xlsx”"}</span>
            <span className="block text-xs text-muted">
              {file ? `${(file.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB · bấm để đổi file` : "File .xlsx, tối đa 60 MB"}
            </span>
          </span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            disabled={pending}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError("");
            }}
          />
        </label>

        <p className="text-xs text-muted">
          Chỉ giữ video của KOC TikTok đã có trong danh sách KOC. Video được tính cho chiến dịch nếu đăng từ ngày gửi mẫu trở đi
          và gắn giỏ đúng sản phẩm TikTok đã chọn trong chiến dịch.
        </p>
      </div>

      <div className="flex flex-col gap-3 px-7 pt-4 pb-6">
        {error ? (
          <p role="alert" className="rounded-sm bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
        ) : pending ? (
          <p role="status" className="flex items-center gap-2 rounded-sm bg-canvas-soft px-4 py-3 text-sm">
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
            <span>
              Đang tải lên và đối chiếu… {elapsed}s
              <span className="block text-xs text-muted">File nhiều KOC có thể mất 20–60 giây, đừng đóng cửa sổ này.</span>
            </span>
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass("outline")} onClick={onClose} disabled={pending}>
            Hủy
          </button>
          <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass("primary")}>
            {pending ? "Đang nhập…" : "Nhập báo cáo"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function TiktokReportDialog({ variant = "outline" }: { variant?: "outline" | "primary" | "soft" }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState(0);
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button
        type="button"
        className={buttonClass(variant)}
        onClick={() => {
          setSession((s) => s + 1);
          dialogRef.current?.showModal();
        }}
      >
        <Upload /> Nhập báo cáo TikTok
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
              <h2 className="text-title font-semibold">Nhập báo cáo video TikTok</h2>
              <p className="mt-1 text-sm text-muted">Tự biết KOC nào đã lên video gắn giỏ, bán bao nhiêu đơn, bao nhiêu tiền.</p>
            </div>
            <button type="button" onClick={close} className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")} aria-label="Đóng">
              <X />
            </button>
          </div>
          {session > 0 ? <ReportForm key={session} onClose={close} /> : null}
        </div>
      </dialog>
    </>
  );
}
