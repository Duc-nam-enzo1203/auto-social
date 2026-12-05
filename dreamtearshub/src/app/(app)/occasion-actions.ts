"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bool, failure, oneOf, optDate, optInt, str, success, type ActionState } from "@/lib/forms";
import { runScan } from "@/lib/notify";

const TYPES = ["BIRTHDAY", "HOLIDAY", "SALE"] as const;

function pathFor(audience: "KOC" | "CUSTOMER") {
  return audience === "KOC" ? "/koc/settings" : "/customers/settings";
}

export async function saveOccasion(
  audience: "KOC" | "CUSTOMER",
  id: number | null,
  _state: ActionState,
  fd: FormData,
): Promise<ActionState> {
  await requireUser();
  const type = oneOf(str(fd, "type"), TYPES, "HOLIDAY");
  const name = str(fd, "name");
  const offer = str(fd, "offer");
  if (!name) return failure("Nhập tên dịp.");
  if (!offer) return failure("Nhập ưu đãi / quà tặng.");

  let month: number | null = null;
  let day: number | null = null;
  let year: number | null = null;
  if (type !== "BIRTHDAY") {
    const date = optDate(fd, "date");
    if (!date) return failure("Chọn ngày diễn ra.");
    month = date.getMonth() + 1;
    day = date.getDate();
    year = bool(fd, "yearly") ? null : date.getFullYear();
  } else if (!id) {
    const exists = await db.occasion.findFirst({ where: { audience, type: "BIRTHDAY" } });
    if (exists) return failure("Đã có quy tắc sinh nhật. Hãy sửa quy tắc hiện có.");
  }

  const data = {
    audience,
    type,
    name,
    offer,
    month,
    day,
    year,
    daysBefore: Math.min(60, Math.max(0, optInt(fd, "daysBefore") ?? 3)),
    active: bool(fd, "active"),
  };

  if (id) await db.occasion.update({ where: { id }, data });
  else await db.occasion.create({ data });

  revalidatePath(pathFor(audience));
  return success();
}

export async function deleteOccasion(id: number) {
  await requireUser();
  const occasion = await db.occasion.delete({ where: { id } });
  revalidatePath(pathFor(occasion.audience));
}

export async function scanNow() {
  await requireUser();
  const created = await runScan();
  revalidatePath("/", "layout");
  return { ok: true, created };
}
