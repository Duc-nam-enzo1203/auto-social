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

const deliveredDateCache = new Map();

async function runOrderDetailTabAction(orderId, messageType) {
  const cleanId = String(orderId || '').replace(/^#/, '').trim();
  if (!cleanId) return null;

  const url = `https://seller-vn.tiktok.com/order/detail?order_no=${encodeURIComponent(cleanId)}&shop_region=VN`;
  let tabId = null;

  try {
    const created = await chrome.tabs.create({ url, active: false });
    tabId = created.id;
    await waitForTabComplete(tabId);
    await sleep(800);

    const res = await chrome.tabs.sendMessage(tabId, { type: messageType });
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

/**
 * Fetches unmasked buyer phone, address, name, SKU/product info, and deliveredDate from TikTok Order Detail.
 * @param {string} orderId
 */
export async function fetchTikTokOrderDetail(orderId) {
  const res = await runOrderDetailTabAction(orderId, 'TIKTOK_EXTRACT_ORDER_DETAIL');
  if (res?.deliveredDate && orderId) {
    const cleanId = String(orderId).replace(/^#/, '').trim();
    deliveredDateCache.set(cleanId, { deliveredDate: res.deliveredDate, ts: Date.now() });
  }
  return res;
}

/**
 * Fetches only the actual delivery date ("DD/MM/YYYY") from the "Thông tin kho vận" drawer on Order Detail.
 * Cached for 10 minutes per orderId to avoid re-opening background tabs on repeated scans.
 * @param {string} orderId
 * @returns {Promise<string>}
 */
export async function fetchTikTokDeliveredDate(orderId) {
  const cleanId = String(orderId || '').replace(/^#/, '').trim();
  if (!cleanId) return '';

  const cached = deliveredDateCache.get(cleanId);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
    return cached.deliveredDate;
  }

  const res = await runOrderDetailTabAction(cleanId, 'TIKTOK_EXTRACT_DELIVERED_DATE');
  const deliveredDate = String(res?.deliveredDate || '').trim();
  if (deliveredDate) {
    deliveredDateCache.set(cleanId, { deliveredDate, ts: Date.now() });
  }
  return deliveredDate;
}

/**
 * Opens TikTok Order Detail for `orderId`, clicks the Chat icon in "Chi tiết khách hàng",
 * waits for the Customer Chat tab to open & finish loading, and returns `{ ok, chatTabId, orderInfo }`.
 * @param {string} orderId
 */
export async function openCustomerChatFromOrderDetail(orderId) {
  const cleanId = String(orderId || '').replace(/^#/, '').trim();
  if (!cleanId) return { ok: false, error: 'Thiếu mã đơn hàng.' };

  const detailUrl = `https://seller-vn.tiktok.com/order/detail?order_no=${encodeURIComponent(cleanId)}&shop_region=VN`;
  let detailTabId = null;
  let shouldCloseDetailTab = true;

  try {
    const existingChatTabs = await chrome.tabs.query({
      url: ['https://seller-vn.tiktok.com/chat/*', 'https://seller.tiktok.com/chat/*'],
    });
    const existingChatIds = new Set(existingChatTabs.map((t) => t.id));

    let detectedChatTabId = null;
    const onCreated = (tab) => {
      if (tab?.id && !existingChatIds.has(tab.id)) {
        const candidateUrl = tab.pendingUrl || tab.url || '';
        if (!candidateUrl || /seller(?:-vn)?\.tiktok\.com\/chat/i.test(candidateUrl)) {
          detectedChatTabId = tab.id;
        }
      }
    };
    const onUpdated = (updatedId, info, tab) => {
      const candidateUrl = info.url || tab?.url || '';
      if (/seller(?:-vn)?\.tiktok\.com\/chat/i.test(candidateUrl)) {
        detectedChatTabId = updatedId;
        if (updatedId === detailTabId) {
          shouldCloseDetailTab = false;
        }
      }
    };
    chrome.tabs.onCreated.addListener(onCreated);
    chrome.tabs.onUpdated.addListener(onUpdated);

    try {
      const created = await chrome.tabs.create({ url: detailUrl, active: true });
      detailTabId = created.id;
      await waitForTabComplete(detailTabId, 18000);
      await sleep(1000);

      // Hook window.open in MAIN world so Chrome's popup blocker cannot swallow the chat URL
      if (chrome.scripting?.executeScript) {
        await chrome.scripting
          .executeScript({
            target: { tabId: detailTabId },
            world: 'MAIN',
            func: () => {
              window.__autosocialCapturedUrls = [];
              if (!window.__autosocialOrigOpen) {
                window.__autosocialOrigOpen = window.open;
                window.open = function (url, target, features) {
                  if (url) {
                    try {
                      window.__autosocialCapturedUrls.push(new URL(String(url), window.location.href).href);
                    } catch {
                      window.__autosocialCapturedUrls.push(String(url));
                    }
                  }
                  try {
                    return window.__autosocialOrigOpen.apply(this, arguments);
                  } catch {
                    return null;
                  }
                };
              }
            },
          })
          .catch(() => {});
      }

      const clickRes = await chrome.tabs.sendMessage(detailTabId, { type: 'TIKTOK_OPEN_CUSTOMER_CHAT' });
      if (!clickRes?.ok) {
        return { ok: false, error: clickRes?.error || 'Không bấm được icon Chat trên đơn hàng.' };
      }

      // Also dispatch full pointer+mouse events in MAIN world in case React ignores isolated-world .click()
      if (chrome.scripting?.executeScript) {
        await chrome.scripting
          .executeScript({
            target: { tabId: detailTabId },
            world: 'MAIN',
            func: () => {
              if ((window.__autosocialCapturedUrls || []).length > 0) return;
              const target =
                document.querySelector('[data-tid="im.action.order_detail_entrance"]') ||
                document.querySelector('svg.arco-icon-contact')?.closest('span, div, button, a');
              if (!target) return;
              const opts = { bubbles: true, cancelable: true, view: window };
              target.dispatchEvent(new PointerEvent('pointerdown', opts));
              target.dispatchEvent(new MouseEvent('mousedown', opts));
              target.dispatchEvent(new PointerEvent('pointerup', opts));
              target.dispatchEvent(new MouseEvent('mouseup', opts));
              target.dispatchEvent(new MouseEvent('click', opts));
            },
          })
          .catch(() => {});
      }

      // Wait up to 3.5s for either a new/updated chat tab OR a captured window.open URL
      let capturedUrl = '';
      for (let i = 0; i < 14; i++) {
        if (detectedChatTabId) break;

        if (chrome.scripting?.executeScript && i >= 2) {
          const resArr = await chrome.scripting
            .executeScript({
              target: { tabId: detailTabId },
              world: 'MAIN',
              func: () => (window.__autosocialCapturedUrls || [])[0] || '',
            })
            .catch(() => []);
          const foundUrl = resArr?.[0]?.result || '';
          if (foundUrl) {
            capturedUrl = foundUrl;
            break;
          }
        }

        const nowChats = await chrome.tabs.query({
          url: ['https://seller-vn.tiktok.com/chat/*', 'https://seller.tiktok.com/chat/*'],
        });
        const newest = nowChats.find((t) => !existingChatIds.has(t.id));
        if (newest?.id) {
          detectedChatTabId = newest.id;
          break;
        }
        await sleep(250);
      }

      if (!detectedChatTabId && capturedUrl) {
        const openedChatTab = await chrome.tabs.create({ url: capturedUrl, active: true });
        detectedChatTabId = openedChatTab.id;
      }

      // Fallback: if TikTok's icon didn't open a new tab, switch to (or open) the Chat tab
      // and search by the unmasked customer username we revealed on Order Detail.
      if (!detectedChatTabId && clickRes.customerName && !/\*{3,}/.test(clickRes.customerName)) {
        const chatTabs = await chrome.tabs.query({
          url: ['https://seller-vn.tiktok.com/chat/*', 'https://seller.tiktok.com/chat/*'],
        });
        let fallbackTabId = chatTabs[0]?.id || null;
        if (!fallbackTabId) {
          const createdChat = await chrome.tabs.create({
            url: 'https://seller-vn.tiktok.com/chat/inbox/current?shop_region=VN&version=v2',
            active: true,
          });
          fallbackTabId = createdChat.id;
          await waitForTabComplete(fallbackTabId, 18000);
          await sleep(1500);
        } else {
          await chrome.tabs.update(fallbackTabId, { active: true }).catch(() => {});
          await sleep(500);
        }

        // Ensure content script is alive in the fallback chat tab
        let openConvRes = await chrome.tabs
          .sendMessage(fallbackTabId, {
            type: 'TIKTOK_OPEN_CONVERSATION_BY_QUERY',
            payload: { query: clickRes.customerName },
          })
          .catch(() => null);

        if (!openConvRes && chrome.scripting?.executeScript) {
          await chrome.scripting
            .executeScript({
              target: { tabId: fallbackTabId },
              files: ['src/content/selectors.js', 'src/content/channels/tiktok-adapter.js', 'src/content/content.js'],
            })
            .catch(() => {});
          await sleep(400);
          openConvRes = await chrome.tabs
            .sendMessage(fallbackTabId, {
              type: 'TIKTOK_OPEN_CONVERSATION_BY_QUERY',
              payload: { query: clickRes.customerName },
            })
            .catch(() => null);
        }

        if (openConvRes?.ok) {
          detectedChatTabId = fallbackTabId;
        }
      }

      if (!detectedChatTabId) {
        return {
          ok: false,
          error: `Đã bấm icon Chat nhưng không mở được tab Tin nhắn (khách: ${clickRes.customerName || 'ẩn'}).`,
        };
      }

      await chrome.tabs.update(detectedChatTabId, { active: true }).catch(() => {});
      const tabInfo = await chrome.tabs.get(detectedChatTabId).catch(() => null);
      if (tabInfo && tabInfo.status !== 'complete') {
        await waitForTabComplete(detectedChatTabId, 15000);
      }
      await sleep(1500);

      return {
        ok: true,
        chatTabId: detectedChatTabId,
        orderInfo: {
          orderId: clickRes.orderId || cleanId,
          customerName: clickRes.customerName || '',
          itemSpec: clickRes.itemSpec || '',
        },
      };
    } finally {
      chrome.tabs.onCreated.removeListener(onCreated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    }
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  } finally {
    if (detailTabId && shouldCloseDetailTab) {
      chrome.tabs.remove(detailTabId).catch(() => {});
    }
  }
}
