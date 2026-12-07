"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isAdmin, requireUser, type CurrentUser } from "@/lib/auth";
import { failure, money, oneOf, optDate, optInt, optStr, str, success, bool, type ActionState } from "@/lib/forms";
import { toDateInput } from "@/lib/format";
import { markKocSamplesSent, ensureKocByHandle } from "@/lib/koc-orders";
import { getSettings } from "@/lib/settings";
import { formatOrderForSheet, getAiConfig } from "@/lib/ai-config";
import { fetchOrdersFromAppsScript, formatOrderItemsForSheet, syncOrderToAppsScript } from "@/lib/apps-script";
import { normalizePhone, parsePrefix } from "@/lib/order-paste";
import { addDays, parseDateInput, startOfDay } from "@/lib/format";

const ORDER_STATUSES = ["NEW", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED", "RETURNED"] as const;
const ISSUE_TYPES = ["COMPLAINT", "SWAP", "RETURN"] as const;
const ISSUE_STATUSES = ["OPEN", "PROCESSING", "RESOLVED", "REJECTED"] as const;

type ItemInput = { variantId: number | null; productName: string; sku?: string; quantity: number; price: number };

function parseItems(raw: string): ItemInput[] {
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .map((i) => ({
        variantId: Number.isInteger(i.variantId) && i.variantId > 0 ? (i.variantId as number) : null,
        productName: String(i.productName ?? "").trim(),
        sku: String(i.sku ?? "").trim() || undefined,
        quantity: Math.max(1, Math.round(Number(i.quantity) || 1)),
        price: Math.max(0, Math.round(Number(i.price) || 0)),
      }))
      .filter((i) => i.productName);
  } catch {
    return [];
  }
}

async function nextOrderCode(date: Date) {
  const prefix = `DN${toDateInput(date).slice(2).replace(/-/g, "")}`;
  const count = await db.order.count({ where: { code: { startsWith: prefix } } });
  for (let n = count + 1; ; n++) {
    const code = `${prefix}-${String(n).padStart(3, "0")}`;
    if (!(await db.order.findUnique({ where: { code }, select: { id: true } }))) return code;
  }
}

function resolveOwner(user: CurrentUser, fd: FormData) {
  return isAdmin(user) ? (optInt(fd, "ownerId") ?? user.id) : user.id;
}

async function assertOrderAccess(user: CurrentUser, id: number) {
  const order = await db.order.findUnique({ where: { id }, select: { ownerId: true } });
  if (!order || (!isAdmin(user) && order.ownerId !== user.id)) throw new Error("Không có quyền với đơn này.");
}

export async function saveOrder(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (id) await assertOrderAccess(user, id);

  const parsed = parseItems(str(fd, "items"));
  if (parsed.length === 0) return failure("Thêm ít nhất một sản phẩm.");
  const variantIds = parsed.flatMap((i) => (i.variantId ? [i.variantId] : []));
  const existing = new Set(
    variantIds.length ? (await db.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true } })).map((v) => v.id) : [],
  );
  const items = parsed.map((i) => ({ ...i, variantId: i.variantId && existing.has(i.variantId) ? i.variantId : null }));
  const orderDate = optDate(fd, "orderDate") ?? new Date();
  let customerName = str(fd, "customerName");
  if (!customerName) return failure("Nhập tên khách hàng.");

  const ownerId = resolveOwner(user, fd);
  const phone = optStr(fd, "phone");
  const address = optStr(fd, "address");
  let customerId = optInt(fd, "customerId");

  let kocId = optInt(fd, "kocId");
  let isKoc = bool(fd, "isKoc");

  const prefix = parsePrefix(customerName);
  if (prefix.kind === "KOC") {
    isKoc = true;
    if (!kocId) {
      const autoKoc = await ensureKocByHandle(prefix.handle, { ownerId, phone, address });
      if (autoKoc) {
        kocId = autoKoc.id;
        customerName = autoKoc.nickname || prefix.handle;
      }
    }
  } else if (isKoc && !kocId && customerName) {
    const autoKoc = await ensureKocByHandle(customerName, { ownerId, phone, address });
    if (autoKoc) {
      kocId = autoKoc.id;
    }
  }

  if (customerId) {
    const customer = await db.customer.findUnique({ where: { id: customerId }, select: { ownerId: true } });
    if (!customer || (!isAdmin(user) && customer.ownerId !== user.id)) customerId = null;
  }
  if (!customerId && bool(fd, "saveCustomer")) {
    const existing = phone ? await db.customer.findFirst({ where: { phone, ownerId } }) : null;
    customerId =
      existing?.id ??
      (
        await db.customer.create({
          data: {
            name: customerName,
            phone,
            address,
            ownerId,
            type: bool(fd, "isWholesale") ? "WHOLESALE" : "RETAIL",
            source: str(fd, "channel") || null,
          },
        })
      ).id;
  }

  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const shippingFee = money(fd, "shippingFee");
  const discount = money(fd, "discount");
  const data = {
    orderDate,
    customerId,
    customerName,
    phone,
    address,
    channel: str(fd, "channel") || "Khác",
    paymentMethod: str(fd, "paymentMethod") || "COD",
    status: oneOf(str(fd, "status"), ORDER_STATUSES, "NEW"),
    subtotal,
    shippingFee,
    discount,
    total: Math.max(0, subtotal + shippingFee - discount),
    kocId,
    isKoc,
    isWholesale: bool(fd, "isWholesale"),
    isExchange: bool(fd, "isExchange"),
    exchangeFee: bool(fd, "isExchange") ? money(fd, "exchangeFee") : 0,
    ownerId,
    note: optStr(fd, "note"),
  };

  if (id) {
    await db.$transaction([
      db.orderItem.deleteMany({ where: { orderId: id } }),
      db.order.update({ where: { id }, data: { ...data, items: { create: items } } }),
    ]);
  } else {
    await db.order.create({ data: { ...data, code: await nextOrderCode(orderDate), items: { create: items } } });
    const settings = await getSettings();
    if (settings.appsScriptUrl && settings.appsScriptAutoSync === "true") {
      const aiConfig = await getAiConfig();
      const isShopFault = data.isExchange && data.exchangeFee === 0;
      const formatted = formatOrderForSheet(
        {
          customerName: data.customerName,
          isExchange: data.isExchange,
          isShopFault,
          total: data.total,
        },
        aiConfig.orderFormatRules,
      );
      const itemSpec = formatOrderItemsForSheet(items);
      const totalQty = items.reduce((s, i) => s + i.quantity, 0);
      await syncOrderToAppsScript(settings.appsScriptUrl, {
        date: toDateInput(orderDate),
        customerName: formatted.customerName,
        phone: data.phone,
        address: data.address,
        itemSpec,
        quantity: totalQty,
        status: formatted.status,
        cod: data.paymentMethod === "COD" ? formatted.cod : "",
        deposit: formatted.deposit,
        orderType: formatted.orderType,
      }).catch(() => {});
    }
  }

  if (data.isKoc && data.kocId && data.status !== "CANCELLED" && data.status !== "RETURNED") {
    if ((await markKocSamplesSent([data.kocId], orderDate)).length) revalidatePath("/koc", "layout");
  }

  revalidatePath("/orders", "layout");
  redirect(`/orders/external?date=${toDateInput(orderDate)}`);
}

export async function setOrderStatus(id: number, status: string) {
  const user = await requireUser();
  await assertOrderAccess(user, id);
  await db.order.update({ where: { id }, data: { status: oneOf(status, ORDER_STATUSES, "NEW") } });
  revalidatePath("/orders", "layout");
}

export async function deleteOrder(id: number) {
  const user = await requireUser();
  await assertOrderAccess(user, id);
  const order = await db.order.delete({ where: { id } });
  revalidatePath("/orders", "layout");
  redirect(`/orders/external?date=${toDateInput(order.orderDate)}`);
}

function normalizeOrderIds(ids: number[]) {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
}

export async function bulkDeleteOrders(ids: number[]) {
  const user = await requireUser();
  const validIds = normalizeOrderIds(ids);
  if (validIds.length === 0) return { error: "Chưa chọn đơn nào." };
  const where = isAdmin(user) ? { id: { in: validIds } } : { id: { in: validIds }, ownerId: user.id };
  const result = await db.order.deleteMany({ where });
  revalidatePath("/orders", "layout");
  return { deleted: result.count };
}

export type BulkOrderPatch = {
  status?: string;
  paymentMethod?: string;
  channel?: string;
  orderDate?: string;
  ownerId?: number;
  isExchange?: boolean;
  exchangeFee?: number;
};

export async function bulkUpdateOrders(ids: number[], patch: BulkOrderPatch) {
  const user = await requireUser();
  const validIds = normalizeOrderIds(ids);
  if (validIds.length === 0) return { error: "Chưa chọn đơn nào." };

  const data: Record<string, unknown> = {};
  if (patch.status && (ORDER_STATUSES as readonly string[]).includes(patch.status)) {
    data.status = patch.status;
  }
  if (patch.paymentMethod && ["COD", "TRANSFER", "CASH"].includes(patch.paymentMethod)) {
    data.paymentMethod = patch.paymentMethod;
  }
  if (typeof patch.channel === "string" && patch.channel.trim()) {
    data.channel = patch.channel.trim();
  }
  if (typeof patch.orderDate === "string" && patch.orderDate.trim()) {
    const parsedDate = parseDateInput(patch.orderDate.trim());
    if (!parsedDate) return { error: "Ngày đơn không hợp lệ." };
    data.orderDate = parsedDate;
  }
  if (isAdmin(user) && typeof patch.ownerId === "number" && Number.isInteger(patch.ownerId) && patch.ownerId > 0) {
    const ownerExists = await db.user.findUnique({ where: { id: patch.ownerId }, select: { id: true } });
    if (ownerExists) data.ownerId = patch.ownerId;
  }
  if (typeof patch.isExchange === "boolean") {
    data.isExchange = patch.isExchange;
    if (!patch.isExchange) {
      data.exchangeFee = 0;
    } else if (typeof patch.exchangeFee === "number" && Number.isFinite(patch.exchangeFee)) {
      data.exchangeFee = Math.max(0, Math.round(patch.exchangeFee));
    }
  }

  if (Object.keys(data).length === 0) {
    return { error: "Chọn ít nhất một trường cần cập nhật." };
  }

  const where = isAdmin(user) ? { id: { in: validIds } } : { id: { in: validIds }, ownerId: user.id };
  const result = await db.order.updateMany({ where, data });
  revalidatePath("/orders", "layout");
  return { updated: result.count };
}

export async function syncExternalDayToAppsScript(dateStr: string) {
  const user = await requireUser();
  const settings = await getSettings();
  if (!settings.appsScriptUrl) {
    return { error: "Chưa cấu hình Google Apps Script URL trong Cài đặt app." };
  }

  const day = startOfDay(parseDateInput(dateStr) ?? new Date());
  const dayKey = toDateInput(day);
  const nextDay = addDays(day, 1);

  const existingOrders = await db.order.findMany({
    where: {
      ...(isAdmin(user) ? {} : { ownerId: user.id }),
      orderDate: { gte: day, lt: nextDay },
      status: { notIn: ["CANCELLED", "RETURNED"] },
    },
    include: { items: true },
    orderBy: { createdAt: "asc" },
  });

  // 1. Pull orders from Google Sheet tab for this day (e.g. "5/12")
  const sheetRes = await fetchOrdersFromAppsScript(settings.appsScriptUrl, dayKey);
  if (!sheetRes.ok) {
    return { error: `Lỗi đọc Google Sheet: ${sheetRes.error}` };
  }

  const existingPhones = new Set(existingOrders.map((o) => normalizePhone(o.phone || "")).filter(Boolean));
  const existingNames = new Set(existingOrders.map((o) => o.customerName.trim().toLowerCase()));

  let pulled = 0;
  for (const row of sheetRes.orders) {
    const cleanPhone = normalizePhone(row.phone || "");
    const cleanName = (row.customerName || "").trim();
    if (!cleanName && !cleanPhone) continue;

    if (cleanPhone && existingPhones.has(cleanPhone)) continue;
    if (!cleanPhone && cleanName && existingNames.has(cleanName.toLowerCase())) continue;

    const prefix = parsePrefix(cleanName);
    const isExchange =
      prefix.kind === "EXCHANGE" || /đổi|dt20/i.test(`${cleanName} ${row.status || ""}`);
    const channel = /^fb\b/i.test(cleanName)
      ? "Facebook"
      : /dream\s*tears|tiktok|tt\b/i.test(cleanName)
        ? "TikTok"
        : "Khác";

    const qty = Math.max(1, Number(row.quantity) || 1);
    const cod = Math.max(0, Number(row.cod) || 0);
    const noteParts = [row.status, row.deposit ? `Cọc: ${row.deposit}` : ""].filter(Boolean);

    await db.order.create({
      data: {
        code: await nextOrderCode(day),
        orderDate: day,
        customerName: cleanName || "Khách hàng",
        phone: cleanPhone || null,
        address: row.address || null,
        channel,
        paymentMethod: "COD",
        status: "NEW",
        subtotal: cod,
        total: cod,
        isExchange,
        exchangeFee: isExchange && cod <= 30000 ? cod : 0,
        ownerId: user.id,
        note: noteParts.join(" · ") || null,
        items: {
          create: [{ productName: row.itemSpec || "Sản phẩm", quantity: qty, price: qty > 0 ? Math.round(cod / qty) : cod }],
        },
      },
    });
    if (cleanPhone) existingPhones.add(cleanPhone);
    if (cleanName) existingNames.add(cleanName.toLowerCase());
    pulled++;
  }

  // 2. Push local orders of this day that are not yet on Google Sheet
  const aiConfig = await getAiConfig();
  let pushed = 0;
  let skipped = 0;
  for (const o of existingOrders) {
    const isShopFault = o.isExchange && o.exchangeFee === 0 && o.total === 0;
    const formatted = formatOrderForSheet(
      {
        customerName: o.customerName,
        isExchange: o.isExchange,
        isShopFault,
        total: o.total,
      },
      aiConfig.orderFormatRules,
    );
    const itemSpec = formatOrderItemsForSheet(o.items);
    const totalQty = o.items.reduce((s, i) => s + i.quantity, 0) || 1;
    const res = await syncOrderToAppsScript(settings.appsScriptUrl, {
      date: dayKey,
      customerName: formatted.customerName,
      phone: o.phone,
      address: o.address,
      itemSpec,
      quantity: totalQty,
      status: formatted.status,
      cod: o.paymentMethod === "COD" ? formatted.cod : "",
      deposit: formatted.deposit,
      orderType: formatted.orderType,
    });
    if (res.ok && res.created) pushed++;
    else if (res.ok && res.duplicate) skipped++;
  }

  revalidatePath("/orders", "layout");
  revalidatePath("/orders/external");
  return { pulled, pushed, skipped, sheetName: sheetRes.sheetName || dayKey };
}

/* ---------- Complaints & swaps ---------- */

export async function saveIssue(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (id) {
    const issue = await db.orderIssue.findUnique({ where: { id }, select: { ownerId: true } });
    if (!issue || (!isAdmin(user) && issue.ownerId !== user.id)) return failure("Không có quyền với khiếu nại này.");
  }

  const orderCode = str(fd, "orderCode");
  const reason = str(fd, "reason");
  if (!orderCode) return failure("Nhập mã đơn.");
  if (!reason) return failure("Nhập lý do.");

  const linked = await db.order.findUnique({ where: { code: orderCode }, select: { id: true, ownerId: true, customerId: true } });
  const order = linked && (isAdmin(user) || linked.ownerId === user.id) ? linked : null;

  const data = {
    type: oneOf(str(fd, "type"), ISSUE_TYPES, "COMPLAINT"),
    status: oneOf(str(fd, "status"), ISSUE_STATUSES, "OPEN"),
    issueDate: optDate(fd, "issueDate") ?? new Date(),
    platform: str(fd, "platform") || "TikTok Shop",
    orderCode,
    orderId: order?.id ?? null,
    customerId: order?.customerId ?? null,
    customerName: optStr(fd, "customerName"),
    phone: optStr(fd, "phone"),
    reason,
    description: optStr(fd, "description"),
    amount: money(fd, "amount"),
    evidenceUrl: optStr(fd, "evidenceUrl"),
    resolution: optStr(fd, "resolution"),
    ownerId: resolveOwner(user, fd),
  };

  if (id) await db.orderIssue.update({ where: { id }, data });
  else await db.orderIssue.create({ data });

  revalidatePath("/orders", "layout");
  return success(id ? "Đã lưu." : "Đã ghi nhận khiếu nại.");
}

export async function setIssueStatus(id: number, status: string) {
  const user = await requireUser();
  const issue = await db.orderIssue.findUnique({ where: { id }, select: { ownerId: true } });
  if (!issue || (!isAdmin(user) && issue.ownerId !== user.id)) return;
  await db.orderIssue.update({ where: { id }, data: { status: oneOf(status, ISSUE_STATUSES, "OPEN") } });
  revalidatePath("/orders", "layout");
}

export async function deleteIssue(id: number) {
  const user = await requireUser();
  const issue = await db.orderIssue.findUnique({ where: { id }, select: { ownerId: true } });
  if (!issue || (!isAdmin(user) && issue.ownerId !== user.id)) return;
  await db.orderIssue.delete({ where: { id } });
  revalidatePath("/orders", "layout");
}
