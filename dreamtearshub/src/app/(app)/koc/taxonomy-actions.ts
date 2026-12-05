"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isUniqueError } from "@/lib/forms";
import { LEVEL_TONES, type TaxonomyItem, type TaxonomyKind } from "@/lib/taxonomy";
import { listTaxonomy as list } from "@/lib/taxonomy-data";

export type TaxonomyResult = { ok: true; items: TaxonomyItem[]; createdId?: number } | { ok: false; error: string };

const LABEL: Record<TaxonomyKind, string> = { category: "Phân loại", level: "Đánh giá" };

function clean(name: string) {
  return name.trim().replace(/\s+/g, " ").slice(0, 60);
}

function cleanTone(tone: string | null | undefined) {
  return LEVEL_TONES.some((t) => t.value === tone) ? (tone as string) : "neutral";
}

function done() {
  revalidatePath("/koc", "layout");
}

export async function createTaxonomy(kind: TaxonomyKind, rawName: string, tone?: string): Promise<TaxonomyResult> {
  await requireUser();
  const name = clean(rawName);
  if (!name) return { ok: false, error: `Nhập tên ${LABEL[kind].toLowerCase()}.` };
  try {
    let createdId: number;
    if (kind === "category") {
      createdId = (await db.kocCategory.create({ data: { name } })).id;
    } else {
      const last = await db.kocLevel.aggregate({ _max: { sortOrder: true } });
      createdId = (await db.kocLevel.create({ data: { name, tone: cleanTone(tone), sortOrder: (last._max.sortOrder ?? -1) + 1 } })).id;
    }
    done();
    return { ok: true, items: await list(kind), createdId };
  } catch (error) {
    if (isUniqueError(error)) return { ok: false, error: `“${name}” đã tồn tại.` };
    throw error;
  }
}

export async function updateTaxonomy(kind: TaxonomyKind, id: number, rawName: string, tone?: string): Promise<TaxonomyResult> {
  await requireUser();
  const name = clean(rawName);
  if (!name) return { ok: false, error: `Nhập tên ${LABEL[kind].toLowerCase()}.` };
  try {
    if (kind === "category") await db.kocCategory.update({ where: { id }, data: { name } });
    else await db.kocLevel.update({ where: { id }, data: { name, tone: cleanTone(tone) } });
  } catch (error) {
    if (isUniqueError(error)) return { ok: false, error: `“${name}” đã tồn tại.` };
    throw error;
  }
  done();
  return { ok: true, items: await list(kind) };
}

export async function deleteTaxonomy(kind: TaxonomyKind, id: number): Promise<TaxonomyResult> {
  await requireUser();
  if (kind === "category") await db.kocCategory.deleteMany({ where: { id } });
  else await db.kocLevel.deleteMany({ where: { id } });
  done();
  return { ok: true, items: await list(kind) };
}

export async function moveLevel(id: number, direction: -1 | 1): Promise<TaxonomyResult> {
  await requireUser();
  const items = await db.kocLevel.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true } });
  const index = items.findIndex((i) => i.id === id);
  const target = index + direction;
  if (index >= 0 && target >= 0 && target < items.length) {
    [items[index], items[target]] = [items[target], items[index]];
    await db.$transaction(items.map((item, i) => db.kocLevel.update({ where: { id: item.id }, data: { sortOrder: i } })));
    done();
  }
  return { ok: true, items: await list("level") };
}
