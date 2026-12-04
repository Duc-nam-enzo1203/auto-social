/**
 * Background Bridge for J&T Express (https://shop.jtexpress.vn/orderTable).
 * Manages short-term caching and routes lookup requests to an open/background J&T tab.
 */

const JT_ORDER_TABLE_URL = 'https://shop.jtexpress.vn/orderTable';
const lookupCache = new Map();

function buildCacheKey({ phone = '', orderId = '' }) {
  const cleanId = String(orderId || '').trim();
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  return cleanId ? `id:${cleanId}` : `phone:${cleanPhone}`;
}

function getCachedLookup(key, ttlMs) {
  const entry = lookupCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttlMs) {
    lookupCache.delete(key);
    return null;
  }
  return entry.result;
}

function setCachedLookup(key, result) {
  if (!key || result?.authError) return;
  lookupCache.set(key, { ts: Date.now(), result });
}

function waitForTabComplete(tabId, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(false);
    }, timeoutMs);

    function onUpdated(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve(true);
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function getOrOpenJtTab() {
  const existing = await chrome.tabs.query({ url: 'https://shop.jtexpress.vn/*' });
  if (existing.length > 0) {
    const orderTab = existing.find((t) => (t.url || '').includes('/orderTable')) || existing[0];
    return { tab: orderTab, createdByBridge: false };
  }
  const created = await chrome.tabs.create({ url: JT_ORDER_TABLE_URL, active: false });
  await waitForTabComplete(created.id);
  return { tab: created, createdByBridge: true };
}

/**
 * Looks up an order on J&T Express via the active Chrome session.
 * @param {{ phone?: string, orderId?: string, cacheMinutes?: number }} params
 */
export async function queryJtOrder({ phone = '', orderId = '', cacheMinutes = 5 } = {}) {
  const key = buildCacheKey({ phone, orderId });
  if (!key || key === 'phone:') {
    return { found: false, error: 'missing_phone_or_id' };
  }

  const ttlMs = Math.max(1, Number(cacheMinutes) || 5) * 60 * 1000;
  const cached = getCachedLookup(key, ttlMs);
  if (cached) {
    return { ...cached, cached: true };
  }

  let openedTabId = null;
  try {
    const { tab, createdByBridge } = await getOrOpenJtTab();
    if (createdByBridge) openedTabId = tab.id;

    const res = await chrome.tabs.sendMessage(tab.id, {
      type: 'JT_LOOKUP_ORDER',
      query: { phone, orderId },
    });

    if (!res?.ok) {
      return { found: false, authError: true, error: res?.error || 'jt_tab_unreachable' };
    }

    const result = res.result || { found: false };
    setCachedLookup(key, result);
    return result;
  } catch (err) {
    return { found: false, authError: true, error: String(err?.message || err) };
  } finally {
    if (openedTabId) {
      chrome.tabs.remove(openedTabId).catch(() => {});
    }
  }
}
