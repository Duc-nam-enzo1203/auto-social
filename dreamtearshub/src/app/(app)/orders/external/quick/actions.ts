"use server";

import { revalidatePath } from "next/cache";
import { isAdmin, requireUser } from "@/lib/auth";
import { parseDateInput } from "@/lib/format";
import { GeminiError, geminiConfigured } from "@/lib/gemini";
import { parseOrderTable } from "@/lib/order-paste";
import { MAX_QUICK_ORDERS, getQuickCatalog, readOrdersWithAi, saveQuickOrders, toDrafts, type QuickCreateInput } from "@/lib/quick-orders";
import type { QuickDraft } from "@/lib/quick-order-types";

const MAX_TEXT = 60_000;

export type ReadResult =
  | { drafts: QuickDraft[]; source: "rules" | "ai"; newKocs?: { id: number; nickname: string; channelId: string }[]; error?: undefined }
  | { error: string; drafts?: undefined };

export async function readQuickOrders(text: string, mode: "auto" | "ai", date: string): Promise<ReadResult> {
  const user = await requireUser();
  const input = String(text ?? "").slice(0, MAX_TEXT);
  if (!input.trim()) return { error: "Dán dữ liệu đơn hàng vào ô trước." };
  const orderDate = parseDateInput(date) ?? new Date();
  const catalog = await getQuickCatalog();

  let raw = mode === "auto" ? parseOrderTable(input) : null;
  let source: "rules" | "ai" = "rules";
  if (!raw) {
    if (!(await geminiConfigured())) {
      return {
        error:
          mode === "ai"
            ? "Chưa cấu hình Gemini API key (Cài đặt app → AI đọc đơn)."
            : "Không nhận ra bảng dữ liệu. Hãy copy cả dòng tiêu đề (TÊN KH, SĐT, ĐỊA CHỈ, SP, SL, …) từ Excel/Sheet, hoặc cấu hình Gemini để AI đọc dữ liệu tự do.",
      };
    }
    try {
      raw = await readOrdersWithAi(input, catalog);
      source = "ai";
    } catch (error) {
      if (error instanceof GeminiError) return { error: `AI không đọc được: ${error.message}` };
      if (error instanceof Error && error.name === "TimeoutError") return { error: "AI phản hồi quá lâu, hãy chia nhỏ dữ liệu rồi thử lại." };
      throw error;
    }
  }
  if (raw.length === 0) return { error: "Không tìm thấy đơn nào trong dữ liệu." };
  if (raw.length > MAX_QUICK_ORDERS) return { error: `Tối đa ${MAX_QUICK_ORDERS} đơn mỗi lần, hãy chia nhỏ dữ liệu.` };
  const { drafts, newKocs } = await toDrafts(raw, { ownerId: user.id, orderDate, catalog });
  return { drafts, source, newKocs };
}

export async function createQuickOrders(input: QuickCreateInput): Promise<{ error: string } | { created: number; date: string; campaigns: number[] }> {
  const user = await requireUser();
  const result = await saveQuickOrders({ userId: user.id, admin: isAdmin(user) }, input);
  if (!("error" in result)) {
    revalidatePath("/orders", "layout");
    revalidatePath("/customers");
    revalidatePath("/koc", "layout");
  }
  return result;
}
