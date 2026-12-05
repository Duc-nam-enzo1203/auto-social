import { cache } from "react";
import { db } from "@/lib/db";
import { REVENUE_WHERE } from "@/lib/labels";
import { getSettings } from "@/lib/settings";
import { tierFor, type LoyaltyTierInfo } from "@/lib/loyalty-shared";
import type { Prisma } from "@/generated/prisma/client";

export type { LoyaltyTierInfo } from "@/lib/loyalty-shared";
export { tierFor, nextTier, tierDiscount } from "@/lib/loyalty-shared";

export type LoyaltyConfig = { basis: "DELIVERED" | "REVENUE"; amountPerPoint: number; tiers: LoyaltyTierInfo[] };

export const getLoyaltyConfig = cache(async (): Promise<LoyaltyConfig> => {
  const [settings, tiers] = await Promise.all([
    getSettings(),
    db.loyaltyTier.findMany({ orderBy: { minPoints: "asc" }, select: { id: true, name: true, minPoints: true, discountPercent: true } }),
  ]);
  return {
    basis: settings.loyaltyBasis === "REVENUE" ? "REVENUE" : "DELIVERED",
    amountPerPoint: Math.max(1, Number(settings.loyaltyAmountPerPoint) || 10_000),
    tiers,
  };
});

/** Orders that earn points: delivered (or every revenue order), never exchanges or KOC shipments. */
export function earningWhere(config: LoyaltyConfig) {
  return config.basis === "DELIVERED" ? { status: "DELIVERED" as const, isExchange: false, isKoc: false } : { ...REVENUE_WHERE, isKoc: false };
}

export function pointsFromSpend(spend: number, config: LoyaltyConfig) {
  return Math.floor(spend / config.amountPerPoint);
}

/** Narrows a customer query to one tier (`tier` = tier id, or "none" for customers below every tier). */
export async function withTierFilter(where: Prisma.CustomerWhereInput, tier: string, config: LoyaltyConfig): Promise<Prisma.CustomerWhereInput> {
  if (!tier) return where;
  const target = tier === "none" ? null : config.tiers.find((t) => String(t.id) === tier);
  if (tier !== "none" && !target) return where;
  const all = await db.customer.findMany({ where, select: { id: true, bonusPoints: true } });
  const points = await pointsOf(all, config);
  const ids = all.filter((c) => (tierFor(points.get(c.id) ?? 0, config.tiers)?.id ?? null) === (target?.id ?? null)).map((c) => c.id);
  return { AND: [where, { id: { in: ids } }] };
}

/** Current points (earned from orders + manual adjustment) per customer id. */
export async function pointsOf(customers: { id: number; bonusPoints: number }[], config?: LoyaltyConfig) {
  const cfg = config ?? (await getLoyaltyConfig());
  const spend = customers.length
    ? await db.order.groupBy({ by: ["customerId"], where: { customerId: { in: customers.map((c) => c.id) }, ...earningWhere(cfg) }, _sum: { total: true } })
    : [];
  const spendOf = new Map(spend.map((s) => [s.customerId, s._sum.total ?? 0]));
  return new Map(customers.map((c) => [c.id, Math.max(0, pointsFromSpend(spendOf.get(c.id) ?? 0, cfg) + c.bonusPoints)]));
}
