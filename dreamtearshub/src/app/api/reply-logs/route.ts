import { NextRequest } from "next/server";
import { handleCorsPreflight, jsonWithCors, verifyAutoSocialApiKey } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function POST(req: NextRequest) {
  const unauth = await verifyAutoSocialApiKey(req);
  if (unauth) return unauth;

  const body = await req.json().catch(() => ({}));
  return jsonWithCors(req, { ok: true, log: { ...body, receivedAt: new Date().toISOString() } }, 201);
}
