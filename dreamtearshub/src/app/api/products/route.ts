import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { handleCorsPreflight, jsonWithCors, verifyAutoSocialApiKey } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function GET(req: NextRequest) {
  const unauth = await verifyAutoSocialApiKey(req);
  if (unauth) return unauth;

  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const rows = await db.product.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q } },
            { tiktokId: { contains: q } },
            { category: { contains: q } },
            { variants: { some: { sellerSku: { contains: q } } } },
          ],
        }
      : undefined,
    include: {
      variants: {
        select: { sellerSku: true, name: true, price: true, stock: true },
      },
    },
    orderBy: { id: "desc" },
    take: 50,
  });

  const products = rows.map((p) => {
    const variantNames = [...new Set(p.variants.map((v) => v.name).filter(Boolean))].join(" | ");
    const skus = [...new Set(p.variants.map((v) => v.sellerSku).filter(Boolean))];
    const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
    const minPrice = p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : p.wholesalePrice ?? 0;
    let images: string[] = [];
    if (p.imageUrls) {
      try {
        const parsed = JSON.parse(p.imageUrls);
        if (Array.isArray(parsed)) images = parsed.filter((u) => typeof u === "string" && u);
      } catch {}
    }
    if (images.length === 0 && p.imageUrl) images = [p.imageUrl];
    return {
      id: p.id,
      sku: skus[0] || p.tiktokId || `SP-${p.id}`,
      name: p.name,
      category: p.category || "",
      colors: variantNames,
      sizes: variantNames,
      price: minPrice,
      externalPrice: p.externalPrice ?? null,
      stock: totalStock,
      imageUrl: p.imageUrl || images[0] || "",
      images,
      sizeChartUrl: p.sizeChartUrl || "",
    };
  });

  return jsonWithCors(req, { ok: true, products });
}
