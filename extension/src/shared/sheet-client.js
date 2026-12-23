/**
 * Google Sheet Client (via Google Apps Script Web App URL).
 * Supports connection ping, duplicate check, and appending new/exchange orders.
 */

const DEFAULT_TIMEOUT_MS = 20000;

export function normalizeVnPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) {
    const rest = digits.slice(2);
    digits = rest.startsWith('0') ? rest : '0' + rest;
  }
  if (digits.startsWith('00') && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 9 && !digits.startsWith('0')) {
    digits = '0' + digits;
  }
  return digits;
}

function formatLocalDateInput(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isValidWebAppUrl(url) {
  return typeof url === 'string' && /^https:\/\/script\.google(?:usercontent)?\.com\//.test(url.trim());
}

async function fetchWithTimeout(fetchFn, url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Quá thời gian chờ Google Sheet (20s).')), timeoutMs);
  try {
    const res = await fetchFn(url, {
      ...options,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Quá thời gian chờ Google Sheet (20s).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tests the Google Apps Script Web App connection.
 * @param {string} webAppUrl
 * @param {Function} [fetchFn]
 * @returns {Promise<{ ok: boolean, error?: string, sheetName?: string, rows?: number }>}
 */
export async function testSheetConnection(webAppUrl, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, error: 'URL Google Apps Script không hợp lệ (cần bắt đầu bằng https://script.google.com/).' };
  }
  try {
    const pingUrl = `${url}${url.includes('?') ? '&' : '?'}action=ping`;
    const data = await fetchWithTimeout(fetchFn, pingUrl, { method: 'GET' });
    if (!data?.ok) {
      return { ok: false, error: data?.error || 'Apps Script trả về lỗi.' };
    }
    return { ok: true, sheetName: data.sheetName, rows: data.rows };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Timeout kết nối Google Sheet.' : String(err?.message || err) };
  }
}

/**
 * Checks if an open order/exchange already exists for the given customerId, phone, or platformOrderId.
 * @param {string} webAppUrl
 * @param {{ customerId?: string, phone?: string, platformOrderId?: string }} query
 * @param {Function} [fetchFn]
 * @returns {Promise<{ ok: boolean, exists: boolean, record?: object, error?: string }>}
 */
export async function checkExistingOrder(webAppUrl, query = {}, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, exists: false, error: 'missing_or_invalid_sheet_url' };
  }
  try {
    const data = await fetchWithTimeout(fetchFn, url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'checkExisting',
        customerId: String(query.customerId || '').trim(),
        phone: normalizeVnPhone(query.phone || ''),
        platformOrderId: String(query.platformOrderId || '').trim(),
      }),
    });
    return {
      ok: Boolean(data?.ok),
      exists: Boolean(data?.exists),
      record: data?.record || null,
      error: data?.error,
    };
  } catch (err) {
    return { ok: false, exists: false, error: String(err?.message || err) };
  }
}

/**
 * Appends a new order or exchange order row to Google Sheet (with server-side dedup).
 * @param {string} webAppUrl
 * @param {object} orderRow
 * @param {Function} [fetchFn]
 * @returns {Promise<{ ok: boolean, created?: boolean, duplicate?: boolean, record?: object, error?: string }>}
 */
export async function appendOrderToSheet(webAppUrl, orderRow = {}, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, error: 'missing_or_invalid_sheet_url' };
  }
  try {
    const rawName = String(orderRow.customerName || '').trim();
    const isExchange = /đổi/i.test(String(orderRow.orderType || 'Đơn đổi'));
    const isMissingItem = orderRow.exchangeType === 'missing_item';
    const isShopFault = orderRow.exchangeType === 'shop_fault';
    const formattedName =
      isExchange && !isMissingItem && rawName && !/^DT/i.test(rawName)
        ? `${isShopFault ? 'DT' : 'DT20'} - ${rawName}`
        : rawName;
    const defaultStatus = isExchange
      ? isMissingItem
        ? 'ĐƠN GỬI BÙ HÀNG THIẾU - KHÔNG THU PHÍ'
        : isShopFault
          ? 'ĐƠN ĐỔI LỖI SHOP - KHÔNG THU PHÍ'
          : 'ĐƠN GIAO HÀNG 1 PHẦN VUI LÒNG GỌI LẠI SHOP'
      : 'Chờ xử lý';
    const defaultCod = isExchange ? (isMissingItem ? 1 : isShopFault ? 0 : 20000) : orderRow.cod ?? '';

    const payload = {
      action: 'appendOrder',
      date: orderRow.date || formatLocalDateInput(),
      channel: orderRow.channel || '',
      orderType: orderRow.orderType || 'Đơn đổi',
      customerId: String(orderRow.customerId || '').trim(),
      customerName: formattedName,
      phone: normalizeVnPhone(orderRow.phone || ''),
      address: String(orderRow.address || '').trim(),
      platformOrderId: String(orderRow.platformOrderId || '').trim(),
      itemSpec: String(orderRow.itemSpec || '').trim(),
      note: String(orderRow.note || '').trim(),
      status: orderRow.status || defaultStatus,
      cod: orderRow.cod !== undefined ? orderRow.cod : defaultCod,
      deposit: orderRow.deposit !== undefined ? orderRow.deposit : '',
      allowDuplicate: Boolean(orderRow.allowDuplicate),
    };

    const data = await fetchWithTimeout(fetchFn, url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    return {
      ok: Boolean(data?.ok),
      created: Boolean(data?.created),
      duplicate: Boolean(data?.duplicate),
      record: data?.record || null,
      rowNumber: data?.rowNumber,
      error: data?.error,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
