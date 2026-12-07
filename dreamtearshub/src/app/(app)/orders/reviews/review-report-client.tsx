"use client";

import { useActionState, useState } from "react";
import { Check, Copy, Save } from "lucide-react";
import { Button, Card, Field } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { saveNegativeReviewReport } from "./actions";

export type ReviewReportFormValues = {
  newCount: number;
  publicRepliedCount: number;
  reportedCount: number;
  reportedOrderCodes: string;
  removedCount: number;
  rejectedCount: number;
  messagedCount: number;
  updatedReviewCount: number;
  topCustomerIssue: string;
  escalationNote: string;
};

export function ReviewReportForm({
  dayKey,
  dayDisplay,
  initial,
}: {
  dayKey: string;
  dayDisplay: string;
  initial: ReviewReportFormValues;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveNegativeReviewReport, {});
  const [values, setValues] = useState<ReviewReportFormValues>(initial);
  const [copied, setCopied] = useState(false);

  function setNum(key: keyof ReviewReportFormValues, raw: string) {
    const n = Math.max(0, Math.round(Number(raw) || 0));
    setValues((prev) => ({ ...prev, [key]: n }));
  }

  function setText(key: keyof ReviewReportFormValues, raw: string) {
    setValues((prev) => ({ ...prev, [key]: raw }));
  }

  async function handleCopyDaily() {
    const orderCodesText = values.reportedOrderCodes.trim()
      ? ` (mã đơn: ${values.reportedOrderCodes.trim()})`
      : "";
    const lines = [
      `BÁO CÁO ĐÁNH GIÁ 1–2 SAO (${dayDisplay}) - Nam Đoàn`,
      `1. Đánh giá 1–2 sao mới: ${values.newCount}`,
      `2. Đã trả lời công khai: ${values.publicRepliedCount}`,
      `3. Đã báo cáo gỡ: ${values.reportedCount}${orderCodesText}`,
      `4. Kết quả: gỡ được ${values.removedCount} / bị từ chối ${values.rejectedCount}`,
      `5. Đã nhắn khách: ${values.messagedCount}`,
      `6. Khách đã sửa đánh giá: ${values.updatedReviewCount}`,
      `7. Lỗi khách hay nhắc nhất hôm nay: ${values.topCustomerIssue.trim() || "Không có"}`,
      `8. Vướng mắc cần anh quyết: ${values.escalationNote.trim() || "Không có"}`,
    ];
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Card className="p-6">
      <form action={action} className="space-y-5">
        <input type="hidden" name="reportDate" value={dayKey} />

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline-soft pb-4">
          <div>
            <h3 className="text-title font-semibold">Phiếu báo cáo 17:30 · {dayDisplay}</h3>
            <p className="mt-0.5 text-xs text-muted">
              Ngày không có việc vẫn lưu số 0 và gửi báo cáo vào nhóm lúc 17:30.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopyDaily}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Đã copy báo cáo 17:30" : "Copy báo cáo 17:30"}
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              <Save />
              {pending ? "Đang lưu..." : "Lưu báo cáo"}
            </Button>
          </div>
        </div>

        {state?.error ? (
          <p className="rounded-xl bg-danger-soft px-3.5 py-2 text-sm font-medium text-danger">{state.error}</p>
        ) : null}
        {state?.ok ? (
          <p className="rounded-xl bg-success-soft px-3.5 py-2 text-sm font-medium text-success">{state.ok}</p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="1. Đánh giá 1–2 sao mới">
            <input
              type="number"
              min={0}
              name="newCount"
              value={values.newCount}
              onChange={(e) => setNum("newCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="2. Đã trả lời công khai">
            <input
              type="number"
              min={0}
              name="publicRepliedCount"
              value={values.publicRepliedCount}
              onChange={(e) => setNum("publicRepliedCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="3. Đã báo cáo gỡ (số lượng)">
            <input
              type="number"
              min={0}
              name="reportedCount"
              value={values.reportedCount}
              onChange={(e) => setNum("reportedCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="5. Đã nhắn khách">
            <input
              type="number"
              min={0}
              name="messagedCount"
              value={values.messagedCount}
              onChange={(e) => setNum("messagedCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="4a. Kết quả: gỡ được">
            <input
              type="number"
              min={0}
              name="removedCount"
              value={values.removedCount}
              onChange={(e) => setNum("removedCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="4b. Kết quả: bị từ chối">
            <input
              type="number"
              min={0}
              name="rejectedCount"
              value={values.rejectedCount}
              onChange={(e) => setNum("rejectedCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="6. Khách đã sửa đánh giá">
            <input
              type="number"
              min={0}
              name="updatedReviewCount"
              value={values.updatedReviewCount}
              onChange={(e) => setNum("updatedReviewCount", e.target.value)}
              className="field num"
            />
          </Field>

          <Field label="3b. Mã đơn đã báo cáo gỡ">
            <input
              type="text"
              name="reportedOrderCodes"
              value={values.reportedOrderCodes}
              onChange={(e) => setText("reportedOrderCodes", e.target.value)}
              placeholder="VD: #5875..., #5868..."
              className="field"
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="7. Lỗi khách hay nhắc nhất hôm nay">
            <input
              type="text"
              name="topCustomerIssue"
              value={values.topCustomerIssue}
              onChange={(e) => setText("topCustomerIssue", e.target.value)}
              placeholder="VD: Mặc rộng/chật size, giao chậm, chỉ thừa..."
              className="field"
            />
          </Field>

          <Field label="8. Vướng mắc cần anh quyết">
            <input
              type="text"
              name="escalationNote"
              value={values.escalationNote}
              onChange={(e) => setText("escalationNote", e.target.value)}
              placeholder="Ghi chú đơn/vấn đề cần xử lý..."
              className="field"
            />
          </Field>
        </div>
      </form>
    </Card>
  );
}

export function CopyWeeklyReportButton({ summaryText }: { summaryText: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(summaryText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Đã copy tổng hợp tuần" : "Copy tổng hợp tuần (Thứ 2)"}
    </Button>
  );
}
