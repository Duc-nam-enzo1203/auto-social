import { NextRequest, NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";

export function corsHeaders(req?: NextRequest) {
  const origin = req?.headers.get("origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-api-key",
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
}

export function handleCorsPreflight(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export function jsonWithCors(req: NextRequest, data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: corsHeaders(req) });
}

export async function verifyAutoSocialApiKey(req: NextRequest) {
  const settings = await getSettings();
  const expected = String(settings.autoSocialApiKey || "").trim();
  const provided = String(req.headers.get("x-api-key") || "").trim();
  if (!expected || provided !== expected) {
    return jsonWithCors(req, { ok: false, error: "Unauthorized: thiếu hoặc sai x-api-key" }, 401);
  }
  return null;
}
