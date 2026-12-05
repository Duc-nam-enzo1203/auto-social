import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/format";
import { normalizePhone } from "@/lib/order-paste";
import { getSettings } from "@/lib/settings";
import { formatOrderForSheet, getAiConfig } from "@/lib/ai-config";
import { formatOrderItemsForSheet, syncOrderToAppsScript } from "@/lib/apps-script";
import { handleCorsPreflight, jsonWithCors, verifyAutoSocialApiKey } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

async function nextOrderCode(date: Date) {
  const prefix = `DN${toDateInput(date).slice(2).replace(/-/g, "")}`;
  const count = await db.order.count({ where: { code: { startsWith: prefix } } });
  for (let n = count + 1; ; n++) {
    const code = `${prefix}-${String(n).padStart(3, "0")}`;
    if (!(await db.order.findUnique({ where: { code }, select: { id: true } }))) return code;
  }
}

export async function POST(req: NextRequest) {
  const unauth = await verifyAutoSocialApiKey(req);
  if (unauth) return unauth;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const phone = normalizePhone(String(body.phone || ""));
  const rawCustomerName = String(body.customerName || "Khách hàng").trim();
  const address = String(body.address || "").trim() || null;
  const itemSpec = String(body.itemSpec || "").trim() || "Sản phẩm";
  const channel = String(body.channel || "TikTok").trim();
  const orderType = String(body.orderType || "Đơn đổi").trim();
  const isExchange = /đổi/i.test(orderType);
  const isShopFault = body.exchangeType === "shop_fault";

  const [aiConfig, settings] = await Promise.all([getAiConfig(), getSettings()]);
  const formatted = formatOrderForSheet(
    {
      customerName: rawCustomerName,
      isExchange,
      isShopFault,
      total: Number(body.cod) || 0,
      deposit: Number(body.deposit) || 0,
    },
    aiConfig.orderFormatRules,
  );

  const note = [body.platformOrderId ? `#${body.platformOrderId}` : "", body.note ? String(body.note) : ""]
    .filter(Boolean)
    .join(" · ");

  if (!body.allowDuplicate) {
    const existing = phone
      ? await db.order.findFirst({
          where: { phone, status: { notIn: ["DELIVERED", "CANCELLED", "RETURNED"] } },
          orderBy: { id: "desc" },
        })
      : await db.order.findFirst({
          where: {
            customerName: formatted.customerName,
            orderDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
            status: { notIn: ["DELIVERED", "CANCELLED", "RETURNED"] },
          },
          orderBy: { id: "desc" },
        });
    if (existing) {
      return jsonWithCors(req, { ok: true, created: false, duplicate: true, record: existing });
    }
  }

  const owner = await db.user.findFirst({ where: { active: true }, orderBy: { id: "asc" }, select: { id: true } });
  if (!owner) {
    return jsonWithCors(req, { ok: false, error: "Chưa có user quản lý đơn trong hệ thống" }, 500);
  }

  const now = new Date();
  const codNum = Number(formatted.cod) || 0;
  const created = await db.order.create({
    data: {
      code: await nextOrderCode(now),
      orderDate: now,
      customerName: formatted.customerName,
      phone: phone || null,
      address,
      channel: channel === "Meta" ? "Facebook" : channel,
      paymentMethod: "COD",
      status: "NEW",
      subtotal: codNum,
      total: codNum,
      isExchange,
      exchangeFee: isExchange ? codNum : 0,
      ownerId: owner.id,
      note: note || null,
      items: {
        create: [{ productName: itemSpec, quantity: 1, price: codNum }],
      },
    },
  });

  if (settings.appsScriptUrl && settings.appsScriptAutoSync === "true") {
    const shortItemSpec = formatOrderItemsForSheet([{ productName: itemSpec, quantity: 1 }]);
    await syncOrderToAppsScript(settings.appsScriptUrl, {
      date: toDateInput(now),
      customerName: formatted.customerName,
      phone,
      address,
      itemSpec: shortItemSpec,
      quantity: 1,
      status: formatted.status,
      cod: formatted.cod,
      deposit: formatted.deposit,
      orderType: formatted.orderType,
    }).catch(() => {});
  }

  return jsonWithCors(req, { ok: true, created: true, duplicate: false, record: created }, 201);
}
