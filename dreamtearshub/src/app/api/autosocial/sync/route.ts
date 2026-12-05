import { NextRequest } from "next/server";
import { buildSyncBundle } from "@/lib/ai-config";
import { handleCorsPreflight, jsonWithCors, verifyAutoSocialApiKey } from "@/lib/autosocial-auth";

export async function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function GET(req: NextRequest) {
  const unauth = await verifyAutoSocialApiKey(req);
  if (unauth) return unauth;

  const bundle = await buildSyncBundle();
  return jsonWithCors(req, bundle);
}
