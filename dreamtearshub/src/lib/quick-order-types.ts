import { skuKey, splitRemark } from "@/lib/order-paste";

export type QuickCatalogItem = { id: number; label: string; sku: string | null; price: number; stock: number };

export type QuickKind = "SALE" | "EXCHANGE" | "KOC";

export type QuickDraftItem = { text: string; quantity: number; variantId: number | null };

export type QuickDraft = {
  key: string;
  include: boolean;
  rawName: string;
  customerName: string;
  phone: string;
  address: string;
  kind: QuickKind;
  exchangeFee: number;
  kocId: number | null;
  kocHandle: string | null;
  customerId: number | null;
  customerLabel: string | null;
  cod: number;
  codMissing: boolean;
  note: string;
  items: QuickDraftItem[];
  duplicateOf: string | null;
};

export type SkuIndex = { bySku: Map<string, QuickCatalogItem>; byLabel: Map<string, QuickCatalogItem> };

/** When several products share a seller SKU, prefer the variant with the most stock. */
export function buildSkuIndex(catalog: QuickCatalogItem[]): SkuIndex {
  const bySku = new Map<string, QuickCatalogItem>();
  const byLabel = new Map<string, QuickCatalogItem>();
  for (const c of catalog) {
    byLabel.set(c.label, c);
    if (!c.sku) continue;
    const key = skuKey(c.sku);
    const current = bySku.get(key);
    if (key && (!current || c.stock > current.stock)) bySku.set(key, c);
  }
  return { bySku, byLabel };
}

export function matchItem(text: string, index: SkuIndex): { item: QuickCatalogItem; remark: string } | null {
  const exact = index.byLabel.get(text.trim());
  if (exact) return { item: exact, remark: "" };
  const { code, remark } = splitRemark(text);
  const item = index.bySku.get(skuKey(code)) ?? index.bySku.get(skuKey(text));
  return item ? { item, remark: index.bySku.get(skuKey(code)) ? remark : "" } : null;
}

export const quickKinds: Record<QuickKind, string> = { SALE: "Đơn bán", EXCHANGE: "Đổi trả", KOC: "Gửi KOC" };
