import { db } from "@/lib/db";
import { addDays, parseDateInput, startOfDay, toDateInput } from "@/lib/format";
import { orderChannels } from "@/lib/labels";
import { variantLabel } from "@/lib/products";
import { generateJson } from "@/lib/gemini";
import { markKocSamplesSent, ensureKocByHandle } from "@/lib/koc-orders";
import { getSettings } from "@/lib/settings";
import { formatOrderForSheet, getAiConfig } from "@/lib/ai-config";
import { formatOrderItemsForSheet, syncOrderToAppsScript } from "@/lib/apps-script";
import { EMPTY_STATUS, parsePrefix, parseMoney, normalizePhone, stripAccents, type RawOrder } from "@/lib/order-paste";
import { buildSkuIndex, matchItem, type QuickCatalogItem, type QuickDraft, type QuickKind } from "@/lib/quick-order-types";

export const MAX_QUICK_ORDERS = 300;

export async function getQuickCatalog(): Promise<QuickCatalogItem[]> {
  const variants = await db.productVariant.findMany({
    select: { id: true, name: true, sellerSku: true, price: true, stock: true, product: { select: { name: true } } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
  });
  return variants.map((v) => ({ id: v.id, label: variantLabel(v.product, v), sku: v.sellerSku, price: v.price, stock: v.stock }));
}

const AI_SCHEMA = {
  type: "object",
  properties: {
    orders: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          phone: { type: "string" },
          address: { type: "string" },
          items: {
            type: "array",
            items: { type: "object", properties: { product: { type: "string" }, quantity: { type: "integer" } }, required: ["product", "quantity"] },
          },
          note: { type: "string" },
          cod: { type: "string" },
        },
        required: ["name", "phone", "address", "items", "note", "cod"],
      },
    },
  },
  required: ["orders"],
};

type AiOrder = { name: string; phone: string; address: string; items: { product: string; quantity: number }[]; note: string; cod: string };

/** Free-form text (chat messages, notes) → raw orders via Gemini. */
export async function readOrdersWithAi(text: string, catalog: QuickCatalogItem[]): Promise<RawOrder[]> {
  const skus = [...new Set(catalog.map((c) => c.sku).filter(Boolean))].slice(0, 1500);
  const prompt = [
    "Bạn là trợ lý lên đơn cho shop thời trang Việt Nam. Tách dữ liệu dưới đây thành danh sách đơn hàng.",
    "Quy tắc:",
    "- Mỗi đơn: tên khách (name), số điện thoại (phone, chỉ chữ số), địa chỉ đầy đủ (address), danh sách sản phẩm (items), ghi chú/trạng thái (note), tiền thu hộ COD (cod, ghi số như trong dữ liệu, để trống nếu không có).",
    '- GIỮ NGUYÊN tiền tố ở đầu tên như "DT20 - ", "DT - ", "DREAM TEARS - " (đó là mã loại đơn của shop).',
    "- Sản phẩm: nếu khớp một mã SKU trong danh sách bên dưới thì ghi đúng mã SKU đó; nếu không chắc thì ghi nguyên văn. Phần ghi chú trong ngoặc như (Hàng cao cấp) giữ lại ở cuối.",
    "- Không bịa thông tin. Trường nào không có thì để chuỗi rỗng.",
    skus.length ? `Danh sách SKU của shop: ${skus.join(" | ")}` : "",
    "Dữ liệu:",
    '"""',
    text.slice(0, 20_000),
    '"""',
  ].join("\n");
  const result = await generateJson<{ orders: AiOrder[] }>(prompt, AI_SCHEMA);
  return (result.orders ?? []).map((o) => ({
    name: String(o.name ?? "").trim(),
    phone: normalizePhone(String(o.phone ?? "")),
    address: String(o.address ?? "").trim(),
    items: (o.items ?? []).filter((i) => i.product).map((i) => ({ text: String(i.product).trim(), quantity: Math.max(1, Math.round(Number(i.quantity) || 1)) })),
    status: String(o.note ?? "").trim(),
    cod: parseMoney(String(o.cod ?? "")),
  }));
}

export type ToDraftsResult = {
  drafts: QuickDraft[];
  newKocs: { id: number; nickname: string; channelId: string }[];
};

/** Applies shop conventions, links KOCs / existing customers, matches SKUs and flags duplicates. */
export async function toDrafts(
  raw: RawOrder[],
  opts: { ownerId: number; orderDate: Date; catalog: QuickCatalogItem[] }
): Promise<ToDraftsResult> {
  const index = buildSkuIndex(opts.catalog);
  const phones = [...new Set(raw.map((r) => r.phone).filter(Boolean))];
  const day = startOfDay(opts.orderDate);
  const [kocs, customers, sameDay] = await Promise.all([
    db.koc.findMany({ select: { id: true, channelId: true, nickname: true, phone: true } }),
    phones.length ? db.customer.findMany({ where: { ownerId: opts.ownerId, phone: { in: phones } }, select: { id: true, name: true, phone: true } }) : [],
    phones.length
      ? db.order.findMany({ where: { phone: { in: phones }, orderDate: { gte: day, lt: addDays(day, 1) } }, select: { code: true, phone: true } })
      : [],
  ]);
  const kocKey = (v: string) => stripAccents(v).toLowerCase().replace(/^@/, "").trim();
  const kocByHandle = new Map<string, (typeof kocs)[number]>();
  for (const k of kocs) {
    kocByHandle.set(kocKey(k.channelId), k);
    if (!kocByHandle.has(kocKey(k.nickname))) kocByHandle.set(kocKey(k.nickname), k);
  }
  const customerByPhone = new Map(customers.map((c) => [c.phone, c]));
  const dupeByPhone = new Map(sameDay.map((o) => [o.phone, o.code]));
  const newKocs: { id: number; nickname: string; channelId: string }[] = [];

  const drafts: QuickDraft[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const prefix = parsePrefix(r.name);
    let koc =
      prefix.kind === "KOC" ? (kocByHandle.get(kocKey(prefix.handle)) ?? (r.phone ? kocs.find((k) => k.phone && normalizePhone(k.phone) === r.phone) : undefined)) : undefined;

    if (prefix.kind === "KOC" && !koc) {
      const autoKoc = await ensureKocByHandle(prefix.handle, {
        ownerId: opts.ownerId,
        phone: r.phone,
        address: r.address,
      });
      if (autoKoc) {
        koc = autoKoc;
        kocByHandle.set(kocKey(autoKoc.channelId), autoKoc);
        kocByHandle.set(kocKey(autoKoc.nickname), autoKoc);
        newKocs.push({ id: autoKoc.id, nickname: autoKoc.nickname, channelId: autoKoc.channelId });
      }
    }

    const customer = prefix.kind !== "KOC" && r.phone ? customerByPhone.get(r.phone) : undefined;
    const status = r.status && !EMPTY_STATUS.test(stripAccents(r.status).trim()) ? r.status : "";
    const remarks: string[] = [];
    const items = r.items.map((it) => {
      const match = matchItem(it.text, index);
      if (match?.remark) remarks.push(`${match.item.sku ?? it.text}: ${match.remark}`);
      return { text: match ? match.item.label : it.text, quantity: it.quantity, variantId: match?.item.id ?? null };
    });
    const cod = prefix.kind === "KOC" ? 0 : (r.cod ?? (prefix.kind === "EXCHANGE" ? prefix.fee : 0));

    drafts.push({
      key: `${Date.now()}-${i}`,
      include: true,
      rawName: r.name,
      customerName: prefix.kind === "SALE" ? r.name : prefix.kind === "EXCHANGE" ? prefix.rest || r.name : koc?.nickname || prefix.handle || r.name,
      phone: r.phone,
      address: r.address,
      kind: prefix.kind,
      exchangeFee: prefix.kind === "EXCHANGE" ? prefix.fee : 0,
      kocId: koc?.id ?? null,
      kocHandle: prefix.kind === "KOC" ? prefix.handle : null,
      customerId: customer?.id ?? null,
      customerLabel: customer ? customer.name : null,
      cod,
      codMissing: prefix.kind === "SALE" && r.cod === null,
      note: [status, ...remarks].filter(Boolean).join(" · "),
      items: items.length ? items : [{ text: "", quantity: 1, variantId: null }],
      duplicateOf: r.phone ? (dupeByPhone.get(r.phone) ?? null) : null,
    });
  }

  return { drafts, newKocs };
}

export type QuickCreateInput = {
  orderDate: string;
  channel: string;
  saveCustomers: boolean;
  drafts: {
    customerName: string;
    phone: string;
    address: string;
    kind: QuickKind;
    exchangeFee: number;
    kocId: number | null;
    customerId: number | null;
    cod: number;
    note: string;
    items: { text: string; quantity: number; variantId: number | null }[];
  }[];
};

const money = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const clean = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
const intOrNull = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

/**
 * Creates the reviewed drafts in one transaction. COD is the amount collected: the gap to the catalog
 * subtotal is booked as shipping (COD above) or discount (COD below) so totals stay consistent on edit.
 */
export async function saveQuickOrders(
  user: { userId: number; admin: boolean },
  input: QuickCreateInput,
): Promise<{ error: string } | { created: number; date: string; campaigns: number[] }> {
  const orderDate = parseDateInput(input.orderDate) ?? new Date();
  const channel = orderChannels.includes(input.channel) ? input.channel : "Khác";
  const drafts = (Array.isArray(input.drafts) ? input.drafts : []).slice(0, MAX_QUICK_ORDERS);
  if (drafts.length === 0) return { error: "Chưa chọn đơn nào." };

  for (const d of drafts) {
    if (d.kind === "KOC" && !d.kocId) {
      const prefix = parsePrefix(d.customerName);
      const handle = prefix.kind === "KOC" ? prefix.handle : d.customerName;
      const autoKoc = await ensureKocByHandle(handle, { ownerId: user.userId, phone: d.phone, address: d.address });
      if (autoKoc) {
        d.kocId = autoKoc.id;
      }
    }
  }

  const orders = drafts.map((d) => ({
    customerName: clean(d.customerName, 120),
    phone: normalizePhone(clean(d.phone, 30)) || null,
    address: clean(d.address) || null,
    kind: (["SALE", "EXCHANGE", "KOC"] as const).includes(d.kind) ? d.kind : "SALE",
    exchangeFee: money(d.exchangeFee),
    kocId: intOrNull(d.kocId),
    customerId: intOrNull(d.customerId),
    cod: money(d.cod),
    note: clean(d.note, 1000) || null,
    items: (Array.isArray(d.items) ? d.items : [])
      .map((i) => ({ text: clean(i.text, 300), quantity: Math.max(1, Math.min(9999, Math.round(Number(i.quantity) || 1))), variantId: intOrNull(i.variantId) }))
      .filter((i) => i.text || i.variantId),
  }));
  const bad = orders.findIndex((o) => !o.customerName || o.items.length === 0);
  if (bad >= 0) return { error: `Đơn thứ ${bad + 1}: cần tên khách và ít nhất một sản phẩm.` };

  const variantIds = [...new Set(orders.flatMap((o) => o.items.flatMap((i) => (i.variantId ? [i.variantId] : []))))];
  const kocIds = [...new Set(orders.flatMap((o) => (o.kocId ? [o.kocId] : [])))];
  const customerIds = [...new Set(orders.flatMap((o) => (o.customerId ? [o.customerId] : [])))];
  const [variants, kocs, customers] = await Promise.all([
    db.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, name: true, sellerSku: true, price: true, product: { select: { name: true } } } }),
    db.koc.findMany({ where: { id: { in: kocIds } }, select: { id: true } }),
    db.customer.findMany({ where: { id: { in: customerIds }, ...(user.admin ? {} : { ownerId: user.userId }) }, select: { id: true } }),
  ]);
  const variantById = new Map(variants.map((v) => [v.id, v]));
  const kocOk = new Set(kocs.map((k) => k.id));
  const customerOk = new Set(customers.map((c) => c.id));
  const prefix = `DN${toDateInput(orderDate).slice(2).replace(/-/g, "")}`;

  const created = await db.$transaction(async (tx) => {
    const taken = new Set((await tx.order.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } })).map((o) => o.code));
    let seq = taken.size;
    const nextCode = () => {
      let code: string;
      do code = `${prefix}-${String(++seq).padStart(3, "0")}`;
      while (taken.has(code));
      taken.add(code);
      return code;
    };

    for (const o of orders) {
      const items = o.items.map((i) => {
        const v = i.variantId ? variantById.get(i.variantId) : undefined;
        return v
          ? { variantId: v.id, productName: variantLabel(v.product, v), sku: v.sellerSku, quantity: i.quantity, price: v.price }
          : { variantId: null, productName: i.text, sku: null, quantity: i.quantity, price: 0 };
      });
      const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
      const total = o.kind === "KOC" ? 0 : o.cod;

      let customerId = o.kind !== "KOC" && o.customerId && customerOk.has(o.customerId) ? o.customerId : null;
      if (!customerId && o.kind !== "KOC" && o.phone) {
        const existing = await tx.customer.findFirst({ where: { ownerId: user.userId, phone: o.phone }, select: { id: true } });
        customerId =
          existing?.id ??
          (input.saveCustomers
            ? (await tx.customer.create({ data: { name: o.customerName, phone: o.phone, address: o.address, ownerId: user.userId, source: channel } })).id
            : null);
      }

      await tx.order.create({
        data: {
          code: nextCode(),
          orderDate,
          customerId,
          customerName: o.customerName,
          phone: o.phone,
          address: o.address,
          channel,
          paymentMethod: "COD",
          status: "NEW",
          subtotal,
          shippingFee: Math.max(0, total - subtotal),
          discount: Math.max(0, subtotal - total),
          total,
          kocId: o.kind === "KOC" && o.kocId && kocOk.has(o.kocId) ? o.kocId : null,
          isKoc: o.kind === "KOC",
          isExchange: o.kind === "EXCHANGE",
          exchangeFee: o.kind === "EXCHANGE" ? o.exchangeFee : 0,
          ownerId: user.userId,
          note: o.note,
          items: { create: items },
        },
      });
    }
    return orders.length;
  });

  const campaigns = await markKocSamplesSent(
    orders.flatMap((o) => (o.kind === "KOC" && o.kocId && kocOk.has(o.kocId) ? [o.kocId] : [])),
    orderDate,
  );

  const settings = await getSettings();
  if (settings.appsScriptUrl && settings.appsScriptAutoSync === "true") {
    const aiConfig = await getAiConfig();
    for (const o of orders) {
      const isExchange = o.kind === "EXCHANGE";
      const isShopFault = isExchange && o.exchangeFee === 0 && o.cod === 0;
      const formatted = formatOrderForSheet(
        {
          customerName: o.customerName,
          isExchange,
          isShopFault,
          total: o.cod,
        },
        aiConfig.orderFormatRules,
      );
      const itemSpec = formatOrderItemsForSheet(
        o.items.map((i) => {
          const v = i.variantId ? variantById.get(i.variantId) : undefined;
          return {
            sku: v?.sellerSku || null,
            productName: v ? variantLabel(v.product, v) : i.text,
            quantity: i.quantity,
          };
        }),
      );
      const totalQty = o.items.reduce((s, i) => s + i.quantity, 0) || 1;
      await syncOrderToAppsScript(settings.appsScriptUrl, {
        date: toDateInput(orderDate),
        customerName: formatted.customerName,
        phone: o.phone,
        address: o.address,
        itemSpec,
        quantity: totalQty,
        status: formatted.status,
        cod: o.kind === "KOC" ? "" : formatted.cod,
        deposit: formatted.deposit,
        orderType: formatted.orderType,
      }).catch(() => {});
    }
  }

  return { created, date: toDateInput(orderDate), campaigns };
}
