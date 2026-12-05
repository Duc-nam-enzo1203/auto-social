import { db } from "@/lib/db";
import type { TaxonomyItem, TaxonomyKind } from "@/lib/taxonomy";

export async function listTaxonomy(kind: TaxonomyKind): Promise<TaxonomyItem[]> {
  if (kind === "category") {
    const rows = await db.kocCategory.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { kocs: true } } } });
    return rows.map((r) => ({ id: r.id, name: r.name, tone: null, count: r._count.kocs }));
  }
  const rows = await db.kocLevel.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { _count: { select: { kocs: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, tone: r.tone, count: r._count.kocs }));
}

export async function getTaxonomies() {
  const [categories, levels] = await Promise.all([listTaxonomy("category"), listTaxonomy("level")]);
  return { categories, levels };
}
