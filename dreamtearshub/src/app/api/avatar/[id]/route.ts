import path from "node:path";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { notFound, unauthorized } from "@/lib/api";
import { AVATAR_DIR } from "@/lib/tiktok";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

export async function GET(_request: Request, ctx: RouteContext<"/api/avatar/[id]">) {
  if (!(await getCurrentUser())) return unauthorized();
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return notFound();

  const koc = await db.koc.findUnique({ where: { id }, select: { avatarPath: true } });
  if (!koc?.avatarPath) return notFound();

  const fileName = path.basename(koc.avatarPath);
  try {
    const file = await readFile(path.join(AVATAR_DIR, fileName));
    return new Response(new Uint8Array(file), {
      headers: {
        "content-type": TYPES[path.extname(fileName).toLowerCase()] ?? "application/octet-stream",
        "cache-control": "private, max-age=3600",
      },
    });
  } catch {
    return notFound();
  }
}
