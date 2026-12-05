import { db } from "@/lib/db";
import { isAdmin, ownerScope, type CurrentUser } from "@/lib/auth";
import { variantLabel, wholesaleOf } from "@/lib/products";
import { getLoyaltyConfig, pointsOf, tierFor } from "@/lib/loyalty";

export type CatalogItem = { id: number; label: string; sku: string | null; price: number; wholesale: number | null; stock: number };

export async function getOrderFormOptions(user: CurrentUser) {
  const [customerRows, kocs, owners, recentItems, variants, loyalty] = await Promise.all([
    db.customer.findMany({
      where: ownerScope(user),
      select: { id: true, name: true, phone: true, address: true, type: true, bonusPoints: true },
      orderBy: { name: "asc" },
    }),
    db.koc.findMany({
      where: { status: { not: "PAUSED" } },
      select: { id: true, nickname: true, channelId: true, platform: true },
      orderBy: { nickname: "asc" },
    }),
    isAdmin(user)
      ? db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : Promise.resolve(null),
    db.orderItem.findMany({
      where: { variantId: null },
      select: { productName: true, price: true },
      orderBy: { id: "desc" },
      take: 500,
    }),
    db.productVariant.findMany({
      select: {
        id: true,
        name: true,
        sellerSku: true,
        price: true,
        wholesalePrice: true,
        stock: true,
        product: { select: { name: true, wholesalePrice: true } },
      },
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
    }),
    getLoyaltyConfig(),
  ]);

  const points = loyalty.tiers.length ? await pointsOf(customerRows, loyalty) : new Map<number, number>();
  const customers = customerRows.map((c) => {
    const tier = tierFor(points.get(c.id) ?? 0, loyalty.tiers);
    return { id: c.id, name: c.name, phone: c.phone, address: c.address, type: c.type, tier: tier ? { name: tier.name, percent: tier.discountPercent } : null };
  });

  const catalog: CatalogItem[] = variants.map((v) => ({
    id: v.id,
    label: variantLabel(v.product, v),
    sku: v.sellerSku,
    price: v.price,
    wholesale: wholesaleOf(v, v.product),
    stock: v.stock,
  }));
  const known = new Set(catalog.map((c) => c.label));
  const products = new Map<string, number>();
  for (const item of recentItems) if (!known.has(item.productName) && !products.has(item.productName)) products.set(item.productName, item.price);

  return {
    customers,
    kocs,
    owners,
    catalog,
    products: [...products].map(([name, price]) => ({ name, price })).sort((a, b) => a.name.localeCompare(b.name, "vi")),
  };
}
