/**
 * Background Bridge for TikTok Shop Order Detail
 * (https://seller-vn.tiktok.com/order/detail?order_no=...).
 * Opens the order detail in a background tab, reveals buyer phone/address, and closes the tab.
 */

function waitForTabComplete(tabId, timeoutMs = 15000) {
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetches unmasked buyer phone, address, name, and SKU/product info from TikTok Order Detail.
 * @param {string} orderId
 */
export async function fetchTikTokOrderDetail(orderId) {
  const cleanId = String(orderId || '').replace(/^#/, '').trim();
  if (!cleanId) return null;

  const url = `https://seller-vn.tiktok.com/order/detail?order_no=${encodeURIComponent(cleanId)}&shop_region=VN`;
  let tabId = null;

  try {
    const created = await chrome.tabs.create({ url, active: false });
    tabId = created.id;
    await waitForTabComplete(tabId);
    await sleep(800);

    const res = await chrome.tabs.sendMessage(tabId, { type: 'TIKTOK_EXTRACT_ORDER_DETAIL' });
    if (res?.ok && res.result) {
      return res.result;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (tabId) {
      chrome.tabs.remove(tabId).catch(() => {});
    }
  }
}
