const APPS_SCRIPT_TIMEOUT_MS = 10_000;

export function isValidAppsScriptUrl(url: string) {
  const clean = String(url || "").trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(?:\?.*)?$/i.test(clean);
}

export async function testAppsScriptConnection(url: string): Promise<{ ok: boolean; sheetName?: string; rows?: number; error?: string }> {
  const clean = String(url || "").trim();
  if (!isValidAppsScriptUrl(clean)) {
    return { ok: false, error: "URL Apps Script không hợp lệ (cần dạng https://script.google.com/macros/s/.../exec)." };
  }
  try {
    const sep = clean.includes("?") ? "&" : "?";
    const res = await fetch(`${clean}${sep}action=ping`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS),
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: "Apps Script không trả về JSON (kiểm tra quyền truy cập: Anyone)." };
    }
    if (!data.ok) {
      return { ok: false, error: String(data.error || "Apps Script trả về lỗi.") };
    }
    return {
      ok: true,
      sheetName: String(data.sheetName || ""),
      rows: Number(data.rows || 0),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type AppsScriptOrderPayload = {
  date?: string;
  customerName: string;
  phone?: string | null;
  address?: string | null;
  itemSpec: string;
  quantity?: number;
  status?: string;
  cod?: number | string;
  deposit?: number | string;
  orderType?: string;
  allowDuplicate?: boolean;
};

export type SheetOrderRow = {
  rowNumber: number;
  customerName: string;
  phone: string;
  address: string;
  itemSpec: string;
  quantity: number;
  status: string;
  cod: number;
  deposit: number;
};

export async function fetchOrdersFromAppsScript(
  url: string,
  dateStr: string,
): Promise<{ ok: boolean; sheetName?: string; orders: SheetOrderRow[]; error?: string }> {
  const clean = String(url || "").trim();
  if (!isValidAppsScriptUrl(clean)) {
    return { ok: false, orders: [], error: "invalid_apps_script_url" };
  }
  try {
    const sep = clean.includes("?") ? "&" : "?";
    const res = await fetch(`${clean}${sep}action=listOrders&date=${encodeURIComponent(dateStr)}`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS),
    });
    const text = await res.text();
    const data = JSON.parse(text);
    if (!data.ok) {
      return { ok: false, orders: [], error: String(data.error || "Apps Script trả về lỗi.") };
    }
    return {
      ok: true,
      sheetName: String(data.sheetName || ""),
      orders: Array.isArray(data.orders) ? (data.orders as SheetOrderRow[]) : [],
    };
  } catch (err) {
    return { ok: false, orders: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function syncOrderToAppsScript(
  url: string,
  payload: AppsScriptOrderPayload,
): Promise<{ ok: boolean; created?: boolean; duplicate?: boolean; rowNumber?: number; error?: string }> {
  const clean = String(url || "").trim();
  if (!isValidAppsScriptUrl(clean)) {
    return { ok: false, error: "invalid_apps_script_url" };
  }
  try {
    const res = await fetch(clean, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "appendOrder",
        date: payload.date ?? "",
        customerName: payload.customerName,
        phone: payload.phone ?? "",
        address: payload.address ?? "",
        itemSpec: payload.itemSpec,
        quantity: payload.quantity ?? 1,
        status: payload.status ?? (payload.orderType === "Đơn đổi" ? "Đơn đổi" : "Chờ xử lý"),
        cod: payload.cod ?? "",
        deposit: payload.deposit ?? "",
        orderType: payload.orderType ?? "Đơn ngoài",
        allowDuplicate: Boolean(payload.allowDuplicate),
      }),
      signal: AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS),
    });
    const text = await res.text();
    const data = JSON.parse(text);
    return {
      ok: Boolean(data.ok),
      created: Boolean(data.created),
      duplicate: Boolean(data.duplicate),
      rowNumber: typeof data.rowNumber === "number" ? data.rowNumber : undefined,
      error: data.error ? String(data.error) : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
