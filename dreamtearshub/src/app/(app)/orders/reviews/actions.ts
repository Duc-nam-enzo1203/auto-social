"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { failure, optStr, str, success, type ActionState } from "@/lib/forms";
import { parseDateInput, startOfDay } from "@/lib/format";

function nonNegInt(fd: FormData, key: string) {
  const n = Number(str(fd, key));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

export async function saveNegativeReviewReport(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const rawDate = str(fd, "reportDate");
  const parsed = parseDateInput(rawDate);
  if (!parsed) return failure("Ngày báo cáo không hợp lệ.");
  const reportDate = startOfDay(parsed);

  const data = {
    newCount: nonNegInt(fd, "newCount"),
    publicRepliedCount: nonNegInt(fd, "publicRepliedCount"),
    reportedCount: nonNegInt(fd, "reportedCount"),
    reportedOrderCodes: optStr(fd, "reportedOrderCodes"),
    removedCount: nonNegInt(fd, "removedCount"),
    rejectedCount: nonNegInt(fd, "rejectedCount"),
    messagedCount: nonNegInt(fd, "messagedCount"),
    updatedReviewCount: nonNegInt(fd, "updatedReviewCount"),
    topCustomerIssue: optStr(fd, "topCustomerIssue"),
    escalationNote: optStr(fd, "escalationNote"),
    ownerId: user.id,
  };

  await db.negativeReviewReport.upsert({
    where: { reportDate },
    create: { reportDate, ...data },
    update: data,
  });

  revalidatePath("/orders/reviews");
  return success("Đã lưu báo cáo đánh giá 1–2 sao.");
}

export async function deleteNegativeReviewReport(id: number) {
  await requireUser();
  await db.negativeReviewReport.delete({ where: { id } }).catch(() => {});
  revalidatePath("/orders/reviews");
}
