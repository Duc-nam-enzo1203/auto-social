import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { handleCorsPreflight, jsonWithCors, verifyAutoSocialApiKey } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

type IncomingItem = {
  code: string;
  category?: string;
  colors?: string[];
  sizes?: string[];
  tiktokPrice?: number | null;
  wholesalePrice?: number | null;
  externalPrice?: number | null;
  stock?: number | null;
  imageUrl?: string;
};

function normalizeCode(raw: string) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function extractProductCode(name: string, skus: Array<string | null>) {
  const msp = String(name || "").match(/MSP\s*:\s*(?:[A-Z]+\s*-\s*)?([A-Za-z0-9]+)/i);
  if (msp) return normalizeCode(msp[1]);
  for (const s of skus) {
    if (!s) continue;
    const head = String(s).split(/[\s\-]/)[0];
    if (head && /^[A-Z]{1,5}\d{1,4}$/i.test(head)) return normalizeCode(head);
  }
  return "";
}

export async function POST(req: NextRequest) {
  const unauth = await verifyAutoSocialApiKey(req);
  if (unauth) return unauth;

  const body = (await req.json().catch(() => ({}))) as { items?: IncomingItem[] };
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return jsonWithCors(req, { ok: false, error: "Không có sản phẩm nào để đồng bộ." }, 400);
  }

  const existingProducts = await db.product.findMany({
    include: { variants: { select: { sellerSku: true } } },
  });

  const byCode = new Map<string, typeof existingProducts>();
  for (const p of existingProducts) {
    const code = extractProductCode(
      p.name,
      p.variants.map((v) => v.sellerSku),
    );
    if (code) {
      const list = byCode.get(code) || [];
      list.push(p);
      byCode.set(code, list);
    }
  }

  let updated = 0;
  let created = 0;

  for (const item of items) {
    const code = normalizeCode(item.code);
    if (!code) continue;

    const extPrice = typeof item.externalPrice === "number" && item.externalPrice > 0 ? Math.round(item.externalPrice) : null;
    const wsPrice = typeof item.wholesalePrice === "number" && item.wholesalePrice > 0 ? Math.round(item.wholesalePrice) : null;
    const ttPrice = typeof item.tiktokPrice === "number" && item.tiktokPrice > 0 ? Math.round(item.tiktokPrice) : 0;

    const matches = byCode.get(code) || [];
    if (matches.length > 0) {
      for (const prod of matches) {
        await db.product.update({
          where: { id: prod.id },
          data: {
            ...(extPrice !== null ? { externalPrice: extPrice } : {}),
            ...(wsPrice !== null && !prod.wholesalePrice ? { wholesalePrice: wsPrice } : {}),
            ...(!prod.imageUrl && item.imageUrl ? { imageUrl: item.imageUrl } : {}),
          },
        });
        updated++;
      }
    } else {
      const name = item.category ? `${item.category} Dream Tears, MSP : ${code}` : `Sản phẩm Dream Tears, MSP : ${code}`;
      await db.product.create({
        data: {
          name,
          category: item.category || null,
          brand: "Dream Tears",
          status: "Đang bán",
          imageUrl: item.imageUrl || null,
          imageUrls: item.imageUrl ? JSON.stringify([item.imageUrl]) : null,
          wholesalePrice: wsPrice,
          externalPrice: extPrice,
          variants: {
            create: [
              {
                sellerSku: code,
                name: [item.colors?.join("/"), item.sizes?.join("/")].filter(Boolean).join(" · "),
                price: ttPrice || extPrice || 0,
                wholesalePrice: wsPrice,
                stock: Math.max(0, Math.round(Number(item.stock) || 0)),
              },
            ],
          },
        },
      });
      created++;
    }
  }

  return jsonWithCors(req, { ok: true, updated, created, total: items.length });
}
