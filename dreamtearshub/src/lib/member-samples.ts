import { db } from "@/lib/db";
import { str } from "@/lib/forms";

type SampleInput = { productId: number | null; variantId: number | null; label: string; quantity: number; unitValue: number };

const MAX_LINES = 30;

const positiveInt = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

/**
 * Reads the `samples` JSON posted by SamplePicker. Returns null when the form has no such field.
 * Product/variant IDs that no longer exist are dropped, keeping the line as free text.
 */
export async function parseSamples(fd: FormData, name = "samples"): Promise<SampleInput[] | null> {
  if (!fd.has(name)) return null;
  let data: unknown;
  try {
    data = JSON.parse(str(fd, name) || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];

  const lines = data
    .slice(0, MAX_LINES)
    .map((raw) => ({
      productId: positiveInt(raw?.productId),
      variantId: positiveInt(raw?.variantId),
      label: String(raw?.label ?? "").trim().slice(0, 300),
      quantity: Math.min(999, Math.max(1, Math.round(Number(raw?.quantity) || 1))),
      unitValue: Math.max(0, Math.round(Number(raw?.unitValue) || 0)),
    }))
    .filter((l) => l.label);

  const variantIds = lines.flatMap((l) => (l.variantId ? [l.variantId] : []));
  const productIds = lines.flatMap((l) => (l.productId ? [l.productId] : []));
  const [variants, products] = await Promise.all([
    variantIds.length ? db.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, productId: true } }) : [],
    productIds.length ? db.product.findMany({ where: { id: { in: productIds } }, select: { id: true } }) : [],
  ]);
  const productOf = new Map(variants.map((v) => [v.id, v.productId]));
  const knownProducts = new Set(products.map((p) => p.id));

  return lines.map((l) => {
    const variantProduct = l.variantId ? productOf.get(l.variantId) : undefined;
    return {
      ...l,
      variantId: variantProduct ? l.variantId : null,
      productId: variantProduct ?? (l.productId && knownProducts.has(l.productId) ? l.productId : null),
    };
  });
}

function summary(lines: { label: string; quantity: number }[]) {
  if (lines.length === 0) return null;
  return lines.map((l) => (l.quantity > 1 ? `${l.label} ×${l.quantity}` : l.label)).join(", ").slice(0, 500);
}

/** Replaces or extends the samples of the given members and refreshes their `sampleProduct` summary. */
export async function writeSamples(memberIds: number[], lines: SampleInput[], mode: "replace" | "append") {
  if (memberIds.length === 0) return;
  await db.$transaction(async (tx) => {
    if (mode === "replace") await tx.kocMemberSample.deleteMany({ where: { memberId: { in: memberIds } } });
    if (lines.length) {
      await tx.kocMemberSample.createMany({ data: memberIds.flatMap((memberId) => lines.map((l) => ({ ...l, memberId }))) });
    }

    const all = await tx.kocMemberSample.findMany({
      where: { memberId: { in: memberIds } },
      orderBy: { id: "asc" },
      select: { memberId: true, label: true, quantity: true },
    });
    const byMember = new Map<number, { label: string; quantity: number }[]>();
    for (const s of all) byMember.set(s.memberId, [...(byMember.get(s.memberId) ?? []), s]);

    const bySummary = new Map<string | null, number[]>();
    for (const id of memberIds) {
      const text = summary(byMember.get(id) ?? []);
      bySummary.set(text, [...(bySummary.get(text) ?? []), id]);
    }
    for (const [sampleProduct, ids] of bySummary) {
      await tx.kocCampaignMember.updateMany({ where: { id: { in: ids } }, data: { sampleProduct } });
    }
  });
}
