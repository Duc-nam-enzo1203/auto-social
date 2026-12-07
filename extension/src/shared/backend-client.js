/**
 * Backend REST API Client for Auto-Chat-Store.
 * Connects the Chrome Extension to the local/self-hosted Backend Server (SQLite + Web Admin).
 */

const DEFAULT_TIMEOUT_MS = 25000;

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function isValidBackendUrl(url) {
  return /^https?:\/\/.+/.test(normalizeBaseUrl(url));
}

async function requestJson(fetchFn, url, options = {}, apiKey = '') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Quá thời gian chờ phản hồi từ server (25s).')), DEFAULT_TIMEOUT_MS);
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
      ...(options.headers || {}),
    };
    const res = await fetchFn(url, { ...options, headers, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Quá thời gian chờ phản hồi từ server (25s).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tests Backend health and API key validity.
 */
export async function testBackendConnection(backendUrl, apiKey = '', fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) {
    return { ok: false, error: 'URL Backend không hợp lệ (cần bắt đầu bằng http:// hoặc https://).' };
  }
  try {
    const data = await requestJson(fetchFn, `${base}/api/health`, { method: 'GET' }, apiKey);
    return {
      ok: Boolean(data?.ok),
      productsCount: data?.productsCount ?? 0,
      ordersCount: data?.ordersCount ?? 0,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Checks for an open duplicate order and creates one if none exists.
 */
export async function syncOrderToBackend(backendUrl, apiKey = '', orderRow = {}, fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) {
    return { ok: false, error: 'missing_backend_url' };
  }
  try {
    return await requestJson(
      fetchFn,
      `${base}/api/orders/check-and-create`,
      {
        method: 'POST',
        body: JSON.stringify(orderRow),
      },
      apiKey
    );
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Searches products (name, SKU, colors, sizes, stock, price) from Backend.
 */
export async function searchBackendProducts(backendUrl, apiKey = '', query = '', fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) return [];
  try {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    const data = await requestJson(fetchFn, `${base}/api/products${q}`, { method: 'GET' }, apiKey);
    return Array.isArray(data?.products) ? data.products : [];
  } catch {
    return [];
  }
}

/**
 * Sends a customer reply / handoff log entry to the Backend Dashboard.
 */
export async function syncReplyLogToBackend(backendUrl, apiKey = '', logEntry = {}, fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) {
    return { ok: false, error: 'missing_backend_url' };
  }
  try {
    return await requestJson(
      fetchFn,
      `${base}/api/reply-logs`,
      {
        method: 'POST',
        body: JSON.stringify(logEntry),
      },
      apiKey
    );
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Pulls full AI & Product sync bundle (products, rules, kbDocs, shopContext, handoffKeywords) from Dashboard.
 */
export async function syncAllFromDashboard(backendUrl, apiKey = '', fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) {
    return { ok: false, error: 'URL Backend không hợp lệ (cần bắt đầu bằng http:// hoặc https://).' };
  }
  try {
    return await requestJson(fetchFn, `${base}/api/autosocial/sync`, { method: 'GET' }, apiKey);
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Sends scraped DreamTearsOS prices (externalPrice, wholesalePrice) to Dashboard.
 */
export async function syncExternalPricesToBackend(backendUrl, apiKey = '', items = [], fetchFn = fetch) {
  const base = normalizeBaseUrl(backendUrl);
  if (!isValidBackendUrl(base)) {
    return { ok: false, error: 'URL Backend không hợp lệ.' };
  }
  try {
    return await requestJson(
      fetchFn,
      `${base}/api/products/sync-external-prices`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      },
      apiKey
    );
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
