import { db } from "@/lib/db";
import { cellNumber, cellText, normalizeKey, type SheetRow } from "@/lib/import/read";
import type { ImportRowError, ImportState } from "@/lib/import/types";
import { mostCommon } from "@/lib/products";

type Mode = "skip" | "update";

type VariantRow = {
  row: number;
  variant: string;
  sellerSku: string | null;
  skuId: string | null;
  price: number | null;
  wholesalePrice: number | null;
  stock: number | null;
};

type ProductGroup = {
  row: number;
  tiktokId: string | null;
  name: string;
  category: string | null;
  brand: string | null;
  status: string | null;
  imageUrl: string | null;
  imageUrls: string[];
  sizeChartUrl: string | null;
  note: string | null;
  variants: VariantRow[];
};

const MAX_REPORTED_ERRORS = 100;
const TIKTOK_ID = /^\d{6,25}$/;

function text(row: SheetRow, key: string, max = 200) {
  const value = cellText(row.cells.get(key) ?? null);
  return value ? value.slice(0, max) : null;
}

function amount(row: SheetRow, key: string) {
  const value = cellNumber(row.cells.get(key) ?? null);
  return value === null ? null : Math.max(0, value);
}

/** TikTok appends internal IDs: "Quần short (601196)", "Trên kệ(1)". */
function stripTiktokId(value: string | null) {
  return value?.replace(/\s*\(\d+\)\s*$/, "").trim() || null;
}

function groupRows(rows: SheetRow[], tiktokFormat: boolean, errors: ImportRowError[]) {
  const groups = new Map<string, ProductGroup>();
  for (const row of rows) {
    const productId = text(row, "productId", 40);
    const skuId = text(row, "skuId", 40);
    if (productId && !TIKTOK_ID.test(productId)) {
      // Seller Center files carry 4 description rows under the header.
      if (tiktokFormat) continue;
      errors.push({ row: row.row, message: `ID sản phẩm TikTok "${productId}" phải là dãy số.` });
      continue;
    }
    const name = text(row, "name", 255);
    if (!name) {
      errors.push({ row: row.row, message: "Thiếu Tên sản phẩm." });
      continue;
    }
    const key = productId ? `t:${productId}` : `n:${normalizeKey(name)}`;
    let group = groups.get(key);
    if (!group) {
      const imgs = ["imageUrl", "image2", "image3", "image4", "image5", "image6", "image7", "image8", "image9"]
        .map((k) => text(row, k, 500))
        .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)));
      const uniqueImgs = [...new Set(imgs)];
      group = {
        row: row.row,
        tiktokId: productId,
        name,
        category: stripTiktokId(text(row, "category", 80)),
        brand: stripTiktokId(text(row, "brand", 80)),
        status: stripTiktokId(text(row, "status", 40)),
        imageUrl: uniqueImgs[0] ?? text(row, "imageUrl", 500),
        imageUrls: uniqueImgs,
        sizeChartUrl: text(row, "sizeChartUrl", 500),
        note: text(row, "note", 2000),
        variants: [],
      };
      groups.set(key, group);
    }
    group.variants.push({
      row: row.row,
      variant: text(row, "variant", 120) ?? "",
      sellerSku: text(row, "sellerSku", 60),
      skuId: skuId && TIKTOK_ID.test(skuId) ? skuId : null,
      price: amount(row, "price"),
      wholesalePrice: amount(row, "wholesalePrice"),
      stock: amount(row, "stock"),
    });
  }
  return [...groups.values()];
}

async function saveProduct(group: ProductGroup, mode: Mode): Promise<"created" | "updated" | "skipped"> {
  const existing = group.tiktokId
    ? await db.product.findUnique({ where: { tiktokId: group.tiktokId }, include: { variants: true } })
    : await db.product.findFirst({ where: { tiktokId: null, name: group.name }, include: { variants: true } });
  if (existing && mode === "skip") return "skipped";

  const groupWholesale = mostCommon(group.variants.map((v) => v.wholesalePrice));
  const productWholesale = groupWholesale ?? existing?.wholesalePrice ?? null;
  const override = (w: number | null) => (w === null || w === productWholesale ? null : w);

  if (!existing) {
    await db.product.create({
      data: {
        tiktokId: group.tiktokId,
        name: group.name,
        category: group.category,
        brand: group.brand,
        status: group.status,
        imageUrl: group.imageUrl,
        imageUrls: group.imageUrls.length > 0 ? JSON.stringify(group.imageUrls) : null,
        sizeChartUrl: group.sizeChartUrl,
        note: group.note,
        wholesalePrice: productWholesale,
        variants: {
          create: group.variants.map((v, i) => ({
            tiktokSkuId: v.skuId,
            sellerSku: v.sellerSku,
            name: v.variant,
            price: v.price ?? 0,
            wholesalePrice: override(v.wholesalePrice),
            stock: v.stock ?? 0,
            sortOrder: i,
          })),
        },
      },
    });
    return "created";
  }

  await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: existing.id },
      data: {
        name: group.name,
        ...(group.category ? { category: group.category } : {}),
        ...(group.brand ? { brand: group.brand } : {}),
        ...(group.status ? { status: group.status } : {}),
        ...(group.imageUrl ? { imageUrl: group.imageUrl } : {}),
        ...(group.imageUrls.length > 0 ? { imageUrls: JSON.stringify(group.imageUrls) } : {}),
        ...(group.sizeChartUrl ? { sizeChartUrl: group.sizeChartUrl } : {}),
        ...(group.note ? { note: group.note } : {}),
        ...(groupWholesale !== null ? { wholesalePrice: groupWholesale } : {}),
      },
    });

    const pool = [...existing.variants];
    let nextOrder = pool.reduce((max, v) => Math.max(max, v.sortOrder + 1), 0);
    for (const v of group.variants) {
      let index = v.skuId ? pool.findIndex((x) => x.tiktokSkuId === v.skuId) : -1;
      if (index < 0) {
        index = pool.findIndex(
          (x) =>
            !(v.skuId && x.tiktokSkuId) &&
            ((v.sellerSku !== null && x.sellerSku === v.sellerSku) || normalizeKey(x.name) === normalizeKey(v.variant)),
        );
      }
      const match = index >= 0 ? pool.splice(index, 1)[0] : null;
      const data = {
        name: v.variant,
        ...(v.skuId ? { tiktokSkuId: v.skuId } : {}),
        ...(v.sellerSku ? { sellerSku: v.sellerSku } : {}),
        ...(v.price !== null ? { price: v.price } : {}),
        ...(v.stock !== null ? { stock: v.stock } : {}),
      };
      const wholesale =
        v.wholesalePrice !== null
          ? { wholesalePrice: override(v.wholesalePrice) }
          : match && match.wholesalePrice === productWholesale
            ? { wholesalePrice: null }
            : {};
      if (match) {
        await tx.productVariant.update({ where: { id: match.id }, data: { ...data, ...wholesale } });
      } else {
        const owner = v.skuId ? await tx.productVariant.findUnique({ where: { tiktokSkuId: v.skuId }, select: { id: true } }) : null;
        if (owner) {
          await tx.productVariant.update({ where: { id: owner.id }, data: { ...data, ...wholesale, productId: existing.id } });
        } else {
          await tx.productVariant.create({ data: { ...data, ...wholesale, productId: existing.id, sortOrder: nextOrder++ } });
        }
      }
    }
  });
  return "updated";
}

export async function importProducts(rows: SheetRow[], keys: Set<string>, mode: Mode): Promise<ImportState> {
  const errors: ImportRowError[] = [];
  const groups = groupRows(rows, keys.has("skuId"), errors);
  const result: ImportState = { ok: true, total: groups.length, created: 0, updated: 0, skipped: 0, failed: errors.length, errors: [], at: 0 };

  for (const group of groups) {
    try {
      result[await saveProduct(group, mode)]++;
    } catch (error) {
      console.error(`[import:products] row ${group.row}`, error);
      result.failed++;
      errors.push({ row: group.row, message: `Không lưu được sản phẩm "${group.name}".` });
    }
  }

  const tiktok = groups.filter((g) => g.tiktokId);
  for (let i = 0; i < tiktok.length; i += 200) {
    await db.$transaction(
      tiktok.slice(i, i + 200).map((g) =>
        db.tiktokProduct.upsert({ where: { id: g.tiktokId! }, create: { id: g.tiktokId!, name: g.name }, update: { name: g.name } }),
      ),
    );
  }

  return { ...result, errors: errors.slice(0, MAX_REPORTED_ERRORS), at: Date.now() };
}
