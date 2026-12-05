import type { TiktokReportImport } from "@/generated/prisma/client";
import { formatDate, formatDateTime } from "@/lib/format";

export function ReportNote({ report }: { report: TiktokReportImport | null }) {
  return (
    <p className="text-sm text-muted">
      {report ? (
        <>
          Báo cáo TikTok gần nhất: kỳ <span className="font-semibold text-ink">{formatDate(report.periodStart)} – {formatDate(report.periodEnd)}</span>,
          nhập lúc {formatDateTime(report.createdAt)} · {report.kocs} KOC có video.
        </>
      ) : (
        "Chưa nhập báo cáo video TikTok. Nhập báo cáo để tự biết KOC nào đã lên video gắn giỏ, số đơn và doanh thu."
      )}
    </p>
  );
}
