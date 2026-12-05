import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { unauthorized } from "@/lib/api";
import { REPORT_MAX_BYTES, ReportError, importVideoReport } from "@/lib/tiktok-report";

export const maxDuration = 300;

/** Body is the raw .xlsx file. This route is excluded from the proxy so large bodies are not buffered or truncated. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > REPORT_MAX_BYTES) {
    return Response.json({ error: `File vượt quá ${REPORT_MAX_BYTES / 1024 / 1024} MB. Hãy xuất khoảng ngày ngắn hơn.` }, { status: 413 });
  }
  if (!request.body) return Response.json({ error: "Chưa chọn file." }, { status: 400 });

  try {
    const result = await importVideoReport(Readable.fromWeb(request.body as WebReadableStream<Uint8Array>), user.id);
    revalidatePath("/koc", "layout");
    return Response.json(result);
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: 422 });
    const message = (error as Error).message ?? "";
    if (/zip|end of central directory|signature/i.test(message)) {
      return Response.json({ error: "File không phải .xlsx hợp lệ." }, { status: 422 });
    }
    throw error;
  }
}
