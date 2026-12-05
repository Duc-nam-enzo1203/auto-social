/**
 * Content Script Adapter for TikTok Shop Order Detail page
 * (https://seller-vn.tiktok.com/order/detail?order_no=...).
 * Clicks eye/reveal icons to unmask buyer phone & address and extracts username, phone, address, and SKU.
 */
(function () {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getCustomerCard() {
    const titleEl = Array.from(document.querySelectorAll('div, span')).find(
      (el) => (el.textContent || '').trim() === 'Chi tiết khách hàng'
    );
    return titleEl ? titleEl.closest('[class*="_card_"]') || titleEl.parentElement?.parentElement : null;
  }

  function clickRevealEyeIcons() {
    let clicked = 0;
    const scope = getCustomerCard() || document;
    // Only click INVISIBLE / CLOSED eye icons (never click close_phone_plaintext!)
    const candidates = Array.from(
      scope.querySelectorAll(
        'svg.arco-icon-eye_invisible, [data-log_click_for="open_phone_plaintext"]'
      )
    );
    for (const el of candidates) {
      if (el.closest('.p-image-img-mask, .p-image-img-wrapper')) continue;
      const clickable = el.closest('span.sc-kGRGSO, button, [role="button"], span[tabindex], a') || el;
      try {
        if (typeof clickable.click === 'function') {
          clickable.click();
        } else {
          clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
        clicked++;
      } catch {
        // Ignore click error
      }
    }
    return clicked;
  }

  function normalizeVnPhone(raw) {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('84') && digits.length >= 10) {
      digits = '0' + digits.slice(2);
    }
    if (digits.length === 9 && !digits.startsWith('0')) {
      digits = '0' + digits;
    }
    return digits;
  }

  function extractProductSummary() {
    const skuLine = Array.from(document.querySelectorAll('div, span')).find((el) =>
      /^SKU người bán:/i.test((el.textContent || '').trim())
    );
    const card = skuLine ? skuLine.closest('.sc-ccVCaX') || skuLine.parentElement?.parentElement : null;
    if (card) {
      const lines = (card.innerText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const name = lines[0] || '';
      const skuText = lines.find((l) => /^SKU người bán:/i.test(l)) || '';
      const cleanSku = skuText.replace(/^SKU người bán:\s*/i, '').trim();
      if (cleanSku) return cleanSku;
      const qtyText = lines.find((l) => /₫\s*x\s*\d+/i.test(l)) || '';
      const variant = lines.find((l) => l !== name && l !== skuText && l !== qtyText && l.length <= 40) || '';
      return [name, variant].filter(Boolean).join(' · ');
    }
    const bodyText = document.body?.innerText || '';
    const m = bodyText.match(/SKU người bán:\s*([^\n]+)/i);
    return m ? m[1].trim() : '';
  }

  function extractBuyerInfo() {
    const card = getCustomerCard();
    if (!card) {
      return { customerName: '', phone: '', address: '' };
    }

    const cardLines = (card.innerText || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // 1. Username ("Tên người dùng" -> next line, e.g. "anh.kit6835")
    let username = '';
    const userIdx = cardLines.findIndex((l) => /^Tên người dùng$/i.test(l));
    if (userIdx >= 0 && cardLines[userIdx + 1] && !/^Địa chỉ/i.test(cardLines[userIdx + 1])) {
      username = cardLines[userIdx + 1];
    }

    // 2. Shipping address block ("Địa chỉ giao hàng")
    let recipientName = '';
    let phone = '';
    let address = '';

    const addrIdx = cardLines.findIndex((l) => /^(Địa chỉ giao hàng|Địa chỉ nhận hàng|Thông tin người nhận)/i.test(l));
    const addrLines = addrIdx >= 0 ? cardLines.slice(addrIdx + 1) : cardLines;

    const phoneLineIdx = addrLines.findIndex((l) => /(?:\(\+?84\)|\+?84|0)(?:[\s.\-_]*\d){8,10}/.test(l));
    if (phoneLineIdx >= 0) {
      const m = addrLines[phoneLineIdx].match(/(?:\(\+?84\)|\+?84|0)(?:[\s.\-_]*\d){8,10}/);
      if (m) phone = normalizeVnPhone(m[0]);
      if (phoneLineIdx > 0) recipientName = addrLines[phoneLineIdx - 1];
      const rawAddrLines = addrLines
        .slice(phoneLineIdx + 1)
        .filter((l) => l && !/^\*+$/.test(l) && !/^\*{4,}/.test(l));
      address = rawAddrLines.join('\n').trim();
    } else {
      const fallbackAddr = addrLines.filter(
        (l) => l.length >= 10 && !/^\*{4,}/.test(l) && /(?:,|phường|xã|quận|huyện|tp|tỉnh|việt nam)/i.test(l)
      );
      address = fallbackAddr.join('\n').trim();
    }

    return {
      customerName: username || recipientName,
      phone,
      address,
    };
  }

  async function extractOrderDetail() {
    // Wait up to 4s for customer card / order detail content to render
    for (let i = 0; i < 8; i++) {
      const txt = document.body?.innerText || '';
      if (/Chi tiết khách hàng|Địa chỉ giao hàng|SKU người bán:/i.test(txt)) break;
      await sleep(500);
    }

    // Click all closed-eye icons and wait until masked asterisks unmask (up to 2.5s)
    for (let attempt = 0; attempt < 2; attempt++) {
      const clicked = clickRevealEyeIcons();
      if (clicked === 0) break;
      for (let w = 0; w < 10; w++) {
        await sleep(250);
        const card = getCustomerCard();
        const stillMasked = card && card.querySelector('svg.arco-icon-eye_invisible, [data-log_click_for="open_phone_plaintext"]');
        if (!stillMasked) break;
      }
    }

    const urlParams = new URLSearchParams(window.location.search);
    const orderId = urlParams.get('order_no') || '';
    const itemSpec = extractProductSummary();
    const { customerName, phone, address } = extractBuyerInfo();

    return {
      orderId,
      customerName,
      phone,
      address,
      itemSpec,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'TIKTOK_EXTRACT_ORDER_DETAIL') return false;
    extractOrderDetail()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  });
})();
