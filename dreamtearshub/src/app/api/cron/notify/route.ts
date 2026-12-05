import { timingSafeEqual } from "node:crypto";
import { runScan } from "@/lib/notify";
import { unauthorized } from "@/lib/api";

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const provided = header || new URL(request.url).searchParams.get("secret") || "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** For an external scheduler (Task Scheduler, cron, uptime pinger) when nobody opens the app. */
export async function GET(request: Request) {
  if (!authorized(request)) return unauthorized();
  const created = await runScan();
  return Response.json({ ok: true, created });
}
