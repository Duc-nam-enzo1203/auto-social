"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isAdmin, requireUser, type CurrentUser } from "@/lib/auth";
import { bool, failure, money, oneOf, optDate, optInt, optStr, str, success, type ActionState } from "@/lib/forms";
import { saveSettings } from "@/lib/settings";
import type { Prisma } from "@/generated/prisma/client";
import type { BulkResult } from "@/components/client/bulk-select";

const METRICS = ["MONTHLY_REVENUE", "MONTHLY_ORDERS", "TOTAL_REVENUE"] as const;

async function assertCustomerAccess(user: CurrentUser, id: number) {
  const customer = await db.customer.findUnique({ where: { id }, select: { ownerId: true } });
  if (!customer || (!isAdmin(user) && customer.ownerId !== user.id)) throw new Error("Không có quyền với khách hàng này.");
}

export async function saveCustomer(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (id) await assertCustomerAccess(user, id);

  const name = str(fd, "name");
  if (!name) return failure("Nhập tên khách hàng.");
  const phone = optStr(fd, "phone");
  let ownerId = user.id;
  if (isAdmin(user)) {
    const requested = optInt(fd, "ownerId");
    if (requested && (await db.user.count({ where: { id: requested } }))) ownerId = requested;
  }

  if (phone) {
    const duplicate = await db.customer.findFirst({
      where: { phone, ownerId, ...(id ? { id: { not: id } } : {}) },
      select: { name: true },
    });
    if (duplicate) return failure(`Số ${phone} đã thuộc khách “${duplicate.name}”.`);
  }

  const data = {
    name,
    phone,
    email: optStr(fd, "email"),
    birthday: optDate(fd, "birthday"),
    address: optStr(fd, "address"),
    type: str(fd, "type") === "WHOLESALE" ? ("WHOLESALE" as const) : ("RETAIL" as const),
    source: optStr(fd, "source"),
    note: optStr(fd, "note"),
    ownerId,
  };

  if (id) await db.customer.update({ where: { id }, data });
  else await db.customer.create({ data });

  revalidatePath("/customers", "layout");
  return success(id ? "Đã lưu." : "Đã thêm khách hàng.");
}

export async function deleteCustomer(id: number) {
  const user = await requireUser();
  await assertCustomerAccess(user, id);
  await db.customer.delete({ where: { id } });
  revalidatePath("/customers", "layout");
  redirect("/customers");
}

const BULK_MAX = 500;

/** Requested ids narrowed to customers the user may edit. */
async function bulkScope(user: CurrentUser, raw: number[]) {
  const ids = [...new Set(raw.filter((n) => Number.isInteger(n) && n > 0))].slice(0, BULK_MAX);
  if (ids.length === 0 || isAdmin(user)) return ids;
  const own = await db.customer.findMany({ where: { id: { in: ids }, ownerId: user.id }, select: { id: true } });
  return own.map((c) => c.id);
}

export async function bulkDeleteCustomers(rawIds: number[]): Promise<BulkResult> {
  const user = await requireUser();
  const ids = await bulkScope(user, rawIds);
  if (ids.length === 0) return { error: "Chưa chọn khách hàng nào." };
  const { count } = await db.customer.deleteMany({ where: { id: { in: ids } } });
  revalidatePath("/customers", "layout");
  return { ok: `Đã xóa ${count} khách hàng.` };
}

export async function bulkUpdateCustomers(rawIds: number[], fd: FormData): Promise<BulkResult> {
  const user = await requireUser();
  const ids = await bulkScope(user, rawIds);
  if (ids.length === 0) return { error: "Chưa chọn khách hàng nào." };

  const data: Prisma.CustomerUncheckedUpdateManyInput = {};
  const type = str(fd, "type");
  if (type === "RETAIL" || type === "WHOLESALE") data.type = type;

  const sourceMode = str(fd, "sourceMode");
  if (sourceMode === "clear") data.source = null;
  else if (sourceMode === "set") {
    const source = str(fd, "source");
    if (!source) return { error: "Nhập nguồn khách." };
    data.source = source;
  }

  if (isAdmin(user) && str(fd, "ownerId")) {
    const ownerId = optInt(fd, "ownerId");
    if (!ownerId || !(await db.user.count({ where: { id: ownerId } }))) return { error: "Tài khoản phụ trách không hợp lệ." };
    data.ownerId = ownerId;
  }

  const rawPoints = str(fd, "points").replace(/\s/g, "");
  if (rawPoints) {
    const points = Number(rawPoints);
    if (!Number.isInteger(points) || points === 0) return { error: "Số điểm phải là số nguyên khác 0 (VD: 50 hoặc -20)." };
    data.bonusPoints = { increment: points };
  }

  if (Object.keys(data).length === 0) return { error: "Chưa chọn thay đổi nào." };
  await db.customer.updateMany({ where: { id: { in: ids } }, data });
  revalidatePath("/customers", "layout");
  return { ok: `Đã cập nhật ${ids.length} khách hàng.` };
}

export async function saveLoyalty(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!isAdmin(user)) return failure("Chỉ quản trị viên được cấu hình tích điểm.");

  const perPoint = money(fd, "amountPerPoint");
  if (perPoint < 1000) return failure("Số tiền cho 1 điểm tối thiểu 1.000 ₫.");

  const names = fd.getAll("tierName").map((v) => String(v).trim());
  const mins = fd.getAll("tierMin").map((v) => String(v).replace(/[\s.,]/g, ""));
  const pcts = fd.getAll("tierPercent").map((v) => String(v).replace(",", ".").trim());
  const tiers: { name: string; minPoints: number; discountPercent: number }[] = [];
  for (let i = 0; i < names.length; i++) {
    if (!names[i] && !mins[i] && !pcts[i]) continue;
    const minPoints = Number(mins[i]);
    const discountPercent = Number(pcts[i] || 0);
    if (!names[i]) return failure(`Hạng thứ ${i + 1}: nhập tên hạng.`);
    if (!Number.isInteger(minPoints) || minPoints < 0) return failure(`Hạng “${names[i]}”: điểm tối thiểu phải là số nguyên ≥ 0.`);
    if (!(discountPercent >= 0 && discountPercent <= 100)) return failure(`Hạng “${names[i]}”: % giảm từ 0 đến 100.`);
    tiers.push({ name: names[i], minPoints, discountPercent });
  }
  if (new Set(tiers.map((t) => t.minPoints)).size !== tiers.length) return failure("Hai hạng không được có cùng điểm tối thiểu.");

  await db.$transaction([db.loyaltyTier.deleteMany(), db.loyaltyTier.createMany({ data: tiers })]);
  await saveSettings({ loyaltyBasis: str(fd, "basis") === "REVENUE" ? "REVENUE" : "DELIVERED", loyaltyAmountPerPoint: String(perPoint) });
  revalidatePath("/", "layout");
  return success("Đã lưu cấu hình tích điểm.");
}

export async function saveCustomerCampaign(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const name = str(fd, "name");
  const reward = str(fd, "reward");
  const threshold = money(fd, "threshold");
  if (!name) return failure("Nhập tên chiến dịch.");
  if (!reward) return failure("Nhập ưu đãi / phần thưởng.");
  if (threshold <= 0) return failure("Nhập mức điều kiện lớn hơn 0.");

  const type = str(fd, "customerType");
  const customerType: "WHOLESALE" | "RETAIL" | null = type === "WHOLESALE" || type === "RETAIL" ? type : null;
  const data = {
    name,
    description: optStr(fd, "description"),
    metric: oneOf(str(fd, "metric"), METRICS, "MONTHLY_REVENUE"),
    threshold,
    reward,
    customerType,
    startDate: optDate(fd, "startDate"),
    endDate: optDate(fd, "endDate"),
    active: bool(fd, "active"),
  };

  const campaign = id
    ? await db.customerCampaign.update({ where: { id }, data })
    : await db.customerCampaign.create({ data });

  revalidatePath("/customers/campaigns");
  if (!id) redirect(`/customers/campaigns?id=${campaign.id}`);
  return success("Đã lưu chiến dịch.");
}

export async function deleteCustomerCampaign(id: number) {
  await requireUser();
  await db.customerCampaign.delete({ where: { id } });
  revalidatePath("/customers/campaigns");
  redirect("/customers/campaigns");
}
