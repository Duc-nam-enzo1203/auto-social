import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { addDays, formatDate, formatNumber, parseDateInput, startOfDay, toDateInput, weekdayName } from "@/lib/format";
import { param } from "@/lib/queries";
import { Badge, EmptyState, PageHeader, SectionTitle, Stat, StatStrip, Table, Td, Th, buttonClass } from "@/components/ui";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteNegativeReviewReport } from "./actions";
import { CopyWeeklyReportButton, ReviewReportForm } from "./review-report-client";

export const metadata: Metadata = { title: "Báo cáo 1–2 sao" };

function startOfWeekMonday(date: Date) {
  const d = startOfDay(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(d, diff);
}

export default async function NegativeReviewsReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const sp = await searchParams;
  const today = startOfDay(new Date());
  const day = parseDateInput(param(sp, "date")) ?? today;
  const dayKey = toDateInput(day);
  const dayDisplay = day.toLocaleDateString("vi-VN");

  const stripStart = addDays(day, -10);
  const stripEnd = addDays(day, 4);
  const weekStart = startOfWeekMonday(day);
  const weekEnd = addDays(weekStart, 7);

  const [report, stripReports, weekReports, recentReports] = await Promise.all([
    db.negativeReviewReport.findUnique({
      where: { reportDate: day },
      include: { owner: { select: { name: true } } },
    }),
    db.negativeReviewReport.findMany({
      where: { reportDate: { gte: stripStart, lt: stripEnd } },
      select: { reportDate: true, newCount: true },
    }),
    db.negativeReviewReport.findMany({
      where: { reportDate: { gte: weekStart, lt: weekEnd } },
      orderBy: { reportDate: "asc" },
    }),
    db.negativeReviewReport.findMany({
      orderBy: { reportDate: "desc" },
      take: 30,
      include: { owner: { select: { name: true } } },
    }),
  ]);

  const stripMap = new Map(stripReports.map((r) => [toDateInput(r.reportDate), r.newCount]));
  const strip = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(stripStart, i);
    const key = toDateInput(date);
    return {
      date,
      key,
      hasReport: stripMap.has(key),
      newCount: stripMap.get(key) ?? 0,
    };
  });

  const weekTotals = weekReports.reduce(
    (acc, r) => ({
      newCount: acc.newCount + r.newCount,
      publicRepliedCount: acc.publicRepliedCount + r.publicRepliedCount,
      reportedCount: acc.reportedCount + r.reportedCount,
      removedCount: acc.removedCount + r.removedCount,
      rejectedCount: acc.rejectedCount + r.rejectedCount,
      messagedCount: acc.messagedCount + r.messagedCount,
      updatedReviewCount: acc.updatedReviewCount + r.updatedReviewCount,
    }),
    {
      newCount: 0,
      publicRepliedCount: 0,
      reportedCount: 0,
      removedCount: 0,
      rejectedCount: 0,
      messagedCount: 0,
      updatedReviewCount: 0,
    },
  );

  const weekLabel = `${formatDate(weekStart)} – ${formatDate(addDays(weekStart, 6))}`;
  const weeklySummaryText = [
    `TỔNG HỢP TUẦN ĐÁNH GIÁ 1–2 SAO (${weekLabel}) - Nam Đoàn`,
    `1. Tổng đánh giá 1–2 sao mới: ${weekTotals.newCount}`,
    `2. Đã trả lời công khai: ${weekTotals.publicRepliedCount}`,
    `3. Đã báo cáo gỡ: ${weekTotals.reportedCount}`,
    `4. Kết quả: gỡ được ${weekTotals.removedCount} / bị từ chối ${weekTotals.rejectedCount}`,
    `5. Đã nhắn khách: ${weekTotals.messagedCount}`,
    `6. Khách đã sửa đánh giá: ${weekTotals.updatedReviewCount}`,
  ].join("\n");

  return (
    <>
      <PageHeader
        title="Báo cáo 1–2 sao."
        description="Theo dõi xử lý đánh giá tiêu cực mỗi ngày (báo cáo 17:30) và tổng hợp tuần (sáng Thứ 2)."
        actions={
          <form method="get" className="flex items-center gap-2">
            <input
              type="date"
              name="date"
              key={dayKey}
              defaultValue={dayKey}
              aria-label="Chọn ngày báo cáo"
              className="field h-10 min-h-10 w-auto rounded-full py-0 text-[13px]"
            />
            <button type="submit" className={buttonClass("outline")}>
              Xem ngày
            </button>
          </form>
        }
      />

      <nav aria-label="Chọn ngày" className="mb-8 flex items-center gap-2">
        <Link
          href={`?date=${toDateInput(addDays(day, -1))}`}
          className={buttonClass("ghost", "sm", "size-10 shrink-0 px-0")}
          aria-label="Ngày trước"
        >
          <ChevronLeft />
        </Link>
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
          {strip.map((d) => {
            const active = d.key === dayKey;
            const isToday = d.key === toDateInput(today);
            return (
              <Link
                key={d.key}
                href={`?date=${d.key}`}
                aria-current={active ? "date" : undefined}
                className="group flex shrink-0 flex-col items-center gap-1.5"
              >
                <span
                  className={clsx(
                    "squircle flex size-14 flex-col items-center justify-center leading-none transition-colors",
                    active ? "bg-ink text-white" : "bg-canvas-soft group-hover:bg-hairline",
                  )}
                >
                  <span className="num text-[20px] font-[650]">{d.date.getDate()}</span>
                  <span className={clsx("mt-1 text-[10px] font-semibold", active ? "text-white/70" : "text-muted")}>
                    {isToday ? "Hôm nay" : `Th${d.date.getMonth() + 1}`}
                  </span>
                </span>
                <span className={clsx("num text-xs", d.hasReport ? "font-semibold text-ink" : "text-faint")}>
                  {d.hasReport ? `${d.newCount}⭐` : "—"}
                </span>
              </Link>
            );
          })}
        </div>
        <Link
          href={`?date=${toDateInput(addDays(day, 1))}`}
          className={buttonClass("ghost", "sm", "size-10 shrink-0 px-0")}
          aria-label="Ngày sau"
        >
          <ChevronRight />
        </Link>
      </nav>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h4 font-[650]">
            {weekdayName(day)}, {dayDisplay}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {report
              ? `Đã lưu báo cáo${report.owner ? ` bởi ${report.owner.name}` : ""}.`
              : "Chưa nhập báo cáo cho ngày này."}
          </p>
        </div>
        {report ? <Badge tone="success">Đã báo cáo</Badge> : <Badge tone="neutral">Chưa nhập</Badge>}
      </div>

      <ReviewReportForm
        key={dayKey}
        dayKey={dayKey}
        dayDisplay={dayDisplay}
        initial={{
          newCount: report?.newCount ?? 0,
          publicRepliedCount: report?.publicRepliedCount ?? 0,
          reportedCount: report?.reportedCount ?? 0,
          reportedOrderCodes: report?.reportedOrderCodes ?? "",
          removedCount: report?.removedCount ?? 0,
          rejectedCount: report?.rejectedCount ?? 0,
          messagedCount: report?.messagedCount ?? 0,
          updatedReviewCount: report?.updatedReviewCount ?? 0,
          topCustomerIssue: report?.topCustomerIssue ?? "",
          escalationNote: report?.escalationNote ?? "",
        }}
      />

      <section className="mt-10">
        <SectionTitle
          title={`Tổng hợp tuần (${weekLabel}).`}
          action={<CopyWeeklyReportButton summaryText={weeklySummaryText} />}
        />
        <StatStrip>
          <Stat label="1–2 sao mới" value={formatNumber(weekTotals.newCount)} note={`${weekReports.length}/7 ngày đã nhập`} />
          <Stat label="Đã trả lời / Nhắn khách" value={`${formatNumber(weekTotals.publicRepliedCount)} / ${formatNumber(weekTotals.messagedCount)}`} />
          <Stat
            label="Báo cáo gỡ (Gỡ / Từ chối)"
            value={`${formatNumber(weekTotals.reportedCount)} (${weekTotals.removedCount} / ${weekTotals.rejectedCount})`}
          />
          <Stat label="Khách đã sửa đánh giá" value={formatNumber(weekTotals.updatedReviewCount)} noteTone="success" />
        </StatStrip>
      </section>

      <section className="mt-10">
        <SectionTitle title="Lịch sử báo cáo gần đây." />
        {recentReports.length === 0 ? (
          <EmptyState title="Chưa có dữ liệu báo cáo nào." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Ngày</Th>
                <Th align="right">1–2⭐ mới</Th>
                <Th align="right">Trả lời CK</Th>
                <Th align="right">Báo cáo gỡ</Th>
                <Th align="right">Gỡ / Từ chối</Th>
                <Th align="right">Nhắn khách</Th>
                <Th align="right">Đã sửa</Th>
                <Th>Lỗi hay nhắc</Th>
                <Th>Vướng mắc</Th>
                <Th><span className="sr-only">Xóa</span></Th>
              </tr>
            </thead>
            <tbody>
              {recentReports.map((r) => {
                const rKey = toDateInput(r.reportDate);
                return (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap font-semibold">
                      <Link href={`?date=${rKey}`} className="hover:underline">
                        {formatDate(r.reportDate)}
                      </Link>
                    </Td>
                    <Td align="right" className="num font-semibold">{r.newCount}</Td>
                    <Td align="right" className="num">{r.publicRepliedCount}</Td>
                    <Td align="right" className="num">
                      {r.reportedCount}
                      {r.reportedOrderCodes ? (
                        <span className="block max-w-[160px] truncate text-xs text-muted">{r.reportedOrderCodes}</span>
                      ) : null}
                    </Td>
                    <Td align="right" className="num whitespace-nowrap">
                      <span className="text-success">{r.removedCount}</span> / <span className="text-danger">{r.rejectedCount}</span>
                    </Td>
                    <Td align="right" className="num">{r.messagedCount}</Td>
                    <Td align="right" className="num font-semibold text-success">{r.updatedReviewCount}</Td>
                    <Td className="max-w-[200px] text-[13px]">
                      {r.topCustomerIssue ? <span className="line-clamp-2">{r.topCustomerIssue}</span> : <span className="text-faint">—</span>}
                    </Td>
                    <Td className="max-w-[200px] text-[13px]">
                      {r.escalationNote ? <span className="line-clamp-2">{r.escalationNote}</span> : <span className="text-faint">—</span>}
                    </Td>
                    <Td align="right">
                      <ConfirmButton
                        action={deleteNegativeReviewReport.bind(null, r.id)}
                        message={`Xóa báo cáo ngày ${formatDate(r.reportDate)}?`}
                        className={buttonClass("ghost", "sm", "size-8 px-0 text-danger")}
                      >
                        <Trash2 />
                      </ConfirmButton>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </section>
    </>
  );
}
