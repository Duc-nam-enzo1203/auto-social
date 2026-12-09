/**
 * Content Script Adapter for TikTok Shop Product Rating page
 * (https://seller-vn.tiktok.com/product/rating*).
 * Locates 1-2 star review rows by Order ID and scrolls them into view for cropped screenshot capture.
 */
(function () {
  if (window.__AUTOTIK_RATING_LOADED__) return;
  window.__AUTOTIK_RATING_LOADED__ = true;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function countFilledStars(rowEl) {
    // TikTok rating rows use SVG stars; filled stars are yellow/orange (#FFB800 / #FFC400 / rgb(255, ...))
    // while empty stars are light gray (#E5E6EB / rgb(229, ...)).
    const svgs = Array.from(rowEl.querySelectorAll('svg'));
    let filled = 0;
    let totalStarSvgs = 0;
    for (const svg of svgs) {
      const box = svg.getBoundingClientRect();
      if (box.width < 10 || box.width > 28 || box.height < 10 || box.height > 28) continue;
      const html = svg.outerHTML.toLowerCase();
      if (!html.includes('path') && !html.includes('polygon')) continue;
      const styleColor = (window.getComputedStyle(svg).color || '').toLowerCase();
      const fillAttr = (svg.querySelector('path, polygon')?.getAttribute('fill') || svg.getAttribute('fill') || '').toLowerCase();
      const isYellow =
        /rgb\(255,\s*(1[6-9]\d|2[0-2]\d)/.test(styleColor) ||
        /#ff[abcf]|#f[a-f0-9]9|#ffa/i.test(fillAttr) ||
        /rgb\(255,\s*(1[6-9]\d|2[0-2]\d)/.test(fillAttr);
      const isGray =
        /rgb\(2[0-4]\d,\s*2[0-4]\d,\s*2[0-4]\d\)/.test(styleColor) ||
        /#[cde][0-9a-f]{5}/i.test(fillAttr) ||
        /rgb\(2[0-4]\d,\s*2[0-4]\d/.test(fillAttr);
      if (isYellow || isGray) {
        totalStarSvgs++;
        if (isYellow) filled++;
      }
    }
    if (totalStarSvgs >= 5 && filled >= 1 && filled <= 5) {
      return filled;
    }
    return 0;
  }

  function findReviewRowElements() {
    const trRows = Array.from(document.querySelectorAll('tr')).filter((tr) => {
      const matches = (tr.innerText || '').match(/(?:ID đơn hàng|Order ID)\s*[:：]\s*\d{8,}/gi) || [];
      return matches.length === 1;
    });
    if (trRows.length > 0) return trRows;

    // Fallback: locate elements directly containing "ID đơn hàng:<digits>" and walk up to row container
    const leaves = Array.from(document.querySelectorAll('div, span')).filter((el) => {
      if (el.children.length > 2) return false;
      return /(?:ID đơn hàng|Order ID)\s*[:：]\s*\d{8,}/i.test(el.textContent || '');
    });
    const rowSet = new Set();
    for (const leaf of leaves) {
      let cur = leaf.parentElement;
      for (let i = 0; i < 8 && cur && cur !== document.body; i++) {
        const rect = cur.getBoundingClientRect();
        const matches = (cur.innerText || '').match(/(?:ID đơn hàng|Order ID)\s*[:：]\s*\d{8,}/gi) || [];
        if (matches.length === 1 && rect.width >= 550 && rect.height >= 60 && rect.height <= 420) {
          rowSet.add(cur);
          break;
        }
        cur = cur.parentElement;
      }
    }
    return Array.from(rowSet);
  }

  function setSearchInputValue(inputEl, text) {
    inputEl.focus();
    const clearBtn = inputEl.parentElement?.querySelector('[class*="clear"]');
    if (clearBtn) clearBtn.click();
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (nativeSetter) nativeSetter.call(inputEl, text);
    else inputEl.value = text;
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    inputEl.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    const suffixBtn = inputEl.closest('.core-input-group')?.querySelector('.core-input-group-suffix');
    if (suffixBtn) suffixBtn.click();
  }

  async function ensureRowVisibleBySearch(orderId) {
    const cleanId = String(orderId || '').replace(/^#/, '').trim();
    const existing = findReviewRowElements().find((el) =>
      new RegExp(`(?:ID đơn hàng|Order ID)\\s*[:：]\\s*${cleanId}\\b`, 'i').test(el.innerText || '')
    );
    if (existing) return existing;

    const searchInput =
      document.querySelector('input[data-tid="m4b_input_search"]') ||
      document.querySelector('input[placeholder*="ID đơn hàng" i]');
    if (!searchInput) return null;

    setSearchInputValue(searchInput, cleanId);
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      const found = findReviewRowElements().find((el) =>
        new RegExp(`(?:ID đơn hàng|Order ID)\\s*[:：]\\s*${cleanId}\\b`, 'i').test(el.innerText || '')
      );
      if (found) return found;
    }
    return null;
  }

  function listRatingRows(options = {}) {
    const maxStars = Number(options.maxStars) || 2;
    const filterSet =
      Array.isArray(options.targetOrderIds) && options.targetOrderIds.length > 0
        ? new Set(options.targetOrderIds.map((id) => String(id).replace(/^#/, '').trim()))
        : null;

    const els = findReviewRowElements();
    const rows = [];
    const seen = new Set();

    for (const el of els) {
      const txt = el.innerText || '';
      const idMatch = txt.match(/(?:ID đơn hàng|Order ID)\s*[:：]\s*(\d{8,})/i);
      if (!idMatch) continue;
      const orderId = idMatch[1].trim();
      if (seen.has(orderId)) continue;
      seen.add(orderId);

      if (filterSet && !filterSet.has(orderId)) continue;

      const stars = countFilledStars(el);
      if (!filterSet && stars > 0 && stars > maxStars) continue;

      const handleMatch = txt.match(/@[^\s\n]+/);
      rows.push({
        orderId,
        stars,
        customerHandle: handleMatch ? handleMatch[0] : '',
      });
    }
    return rows;
  }

  async function scrollToRatingRow(orderId, useSearch = false) {
    const cleanId = String(orderId || '').replace(/^#/, '').trim();
    const rowEl = useSearch
      ? await ensureRowVisibleBySearch(cleanId)
      : findReviewRowElements().find((el) =>
          new RegExp(`(?:ID đơn hàng|Order ID)\\s*[:：]\\s*${cleanId}\\b`, 'i').test(el.innerText || '')
        );
    if (!rowEl) {
      return { ok: false, error: `Không tìm thấy dòng đánh giá của đơn #${cleanId}.` };
    }

    rowEl.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    await sleep(200);

    const r = rowEl.getBoundingClientRect();
    const pad = 6;
    const x = Math.max(0, Math.floor(r.left - pad));
    const y = Math.max(0, Math.floor(r.top - pad));
    const width = Math.min(window.innerWidth - x, Math.ceil(r.width + pad * 2));
    const height = Math.min(window.innerHeight - y, Math.ceil(r.height + pad * 2));

    if (width < 50 || height < 30) {
      return { ok: false, error: `Kích thước dòng đánh giá #${cleanId} không hợp lệ.` };
    }

    return {
      ok: true,
      orderId: cleanId,
      stars: countFilledStars(rowEl),
      rect: { x, y, width, height },
      dpr: window.devicePixelRatio || 1,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'TIKTOK_LIST_RATING_ROWS') {
      sendResponse({ ok: true, rows: listRatingRows(message.payload || {}) });
      return true;
    }
    if (message?.type === 'TIKTOK_SCROLL_TO_RATING_ROW') {
      scrollToRatingRow(message.payload?.orderId, Boolean(message.payload?.useSearch))
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
    return false;
  });
})();
