import { db } from "@/lib/db";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { unauthorized } from "@/lib/api";
import { excelResponse } from "@/lib/excel";
import { IMPORT_KINDS, IMPORT_SPECS, type ImportKind } from "@/lib/import/specs";
import { buildTemplate } from "@/lib/import/template";

export async function GET(_request: Request, ctx: RouteContext<"/api/import-template/[kind]">) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const { kind } = await ctx.params;
  if (!IMPORT_KINDS.includes(kind as ImportKind)) return new Response("Not found", { status: 404 });
  const spec = IMPORT_SPECS[kind as ImportKind];

  const lookups: Record<string, string[]> = {};
  if (isAdmin(user)) {
    const users = await db.user.findMany({ where: { active: true }, select: { name: true }, orderBy: { name: "asc" } });
    lookups.owner = users.map((u) => u.name);
  }
  if (kind === "kocs") {
    const [categories, levels] = await Promise.all([
      db.kocCategory.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      db.kocLevel.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ]);
    lookups.category = categories.map((c) => c.name);
    lookups.level = levels.map((l) => l.name);
  }

  return excelResponse(await buildTemplate(spec, lookups), spec.fileBase);
}
