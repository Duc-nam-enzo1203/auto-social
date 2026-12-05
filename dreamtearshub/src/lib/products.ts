import { formatVnd } from "@/lib/format";

type Priced = { price: number; wholesalePrice: number | null };

export function wholesaleOf(variant: Pick<Priced, "wholesalePrice">, product: { wholesalePrice: number | null }) {
  return variant.wholesalePrice ?? product.wholesalePrice;
}

export function mostCommon(values: (number | null)[]) {
  const counts = new Map<number, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: number | null = null;
  for (const [value, n] of counts) if (best === null || n > counts.get(best)!) best = value;
  return best;
}

/** "259.000 ₫" or "199.000 – 259.000 ₫"; "—" when nothing is priced. */
export function formatPriceRange(values: (number | null)[]) {
  const nums = values.filter((v): v is number => v !== null && v > 0);
  if (nums.length === 0) return "—";
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return min === max ? formatVnd(min) : `${formatVnd(min).replace(/\s*₫$/, "")} – ${formatVnd(max)}`;
}

/** Rounds to the nearest 1.000 ₫. */
export function percentOf(price: number, percent: number) {
  return Math.round((price * percent) / 100 / 1000) * 1000;
}

export function variantLabel(product: { name: string }, variant: { name: string }) {
  return variant.name ? `${product.name} · ${variant.name}` : product.name;
}
