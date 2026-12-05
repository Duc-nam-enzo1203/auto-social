import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { handleCorsPreflight, jsonWithCors } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function GET(req: NextRequest) {
  const settings = await getSettings();
  const expected = String(settings.autoSocialApiKey || "").trim();
  const provided = String(req.headers.get("x-api-key") || "").trim();

  if (expected && provided !== expected) {
    return jsonWithCors(req, { ok: false, error: "Sai hoặc thiếu x-api-key" }, 401);
  }
  if (!expected && provided) {
    return jsonWithCors(req, { ok: false, error: "Chưa cấu hình AutoSocial API Key trong Cài đặt app" }, 401);
  }

  const [productsCount, ordersCount] = await Promise.all([db.product.count(), db.order.count()]);
  return jsonWithCors(req, { ok: true, productsCount, ordersCount });
}
