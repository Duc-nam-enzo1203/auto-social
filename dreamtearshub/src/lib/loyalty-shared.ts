/** Client-safe loyalty helpers (no database access). */

export type LoyaltyTierInfo = { id: number; name: string; minPoints: number; discountPercent: number };

/** Highest tier whose threshold is reached; tiers must be sorted by minPoints ascending. */
export function tierFor(points: number, tiers: LoyaltyTierInfo[]) {
  let found: LoyaltyTierInfo | null = null;
  for (const t of tiers) if (points >= t.minPoints) found = t;
  return found;
}

export function nextTier(points: number, tiers: LoyaltyTierInfo[]) {
  return tiers.find((t) => t.minPoints > points) ?? null;
}

/** Discount in VND for an order subtotal, rounded to 1.000 ₫. */
export function tierDiscount(subtotal: number, percent: number) {
  if (!percent || subtotal <= 0) return 0;
  return Math.round((subtotal * percent) / 100 / 1000) * 1000;
}
