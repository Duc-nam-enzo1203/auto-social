/**
 * Content Script Adapter for TikTok Shop Order Detail page
 * (https://seller-vn.tiktok.com/order/detail?order_no=...).
 * Clicks eye/reveal icons to unmask buyer phone & address and extracts product/SKU info.
 */
(function () {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function clickRevealEyeIcons() {
    let clicked = 0;
    const candidates = Array.from(
      document.querySelectorAll(
        'svg.arco-icon-eye, [data-uid*="eye" i], [aria-label*="hiển thị" i], [aria-label*="show" i], [aria-label*="xem" i]'
      )
    );
    for (const el of candidates) {
      // Skip product image zoom overlay icons
      if (el.closest('.p-image-img-mask, .p-image-img-wrapper')) continue;
      const clickable = el.closest('button, [role="button"], span[tabindex], a') || el;
      try {
        clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        clicked++;
      } catch {
        // Ignore click error
      }
    }
    return clicked;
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
      const qtyText = lines.find((l) => /₫\s*x\s*\d+/i.test(l)) || '';
      const variant = lines.find((l) => l !== name && l !== skuText && l !== qtyText && l.length <= 40) || '';
      const cleanSku = skuText.replace(/^SKU người bán:\s*/i, '').trim();
      return [cleanSku || name, variant].filter(Boolean).join(' · ');
    }
    const bodyText = document.body?.innerText || '';
    const m = bodyText.match(/SKU người bán:\s*([^\n]+)/i);
    return m ? m[1].trim() : '';
  }

  function extractBuyerInfo() {
    const bodyText = document.body?.innerText || '';
    const lines = bodyText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // Find unmasked Vietnamese phone number
    const phoneMatch = bodyText.match(/(?:\+?84|0)(?:[\s.\-_]*\d){8,10}/);
    const phone = phoneMatch ? phoneMatch[0].replace(/[\s.\-_]/g, '') : '';

    // Find address section near "Thông tin người nhận" / "Địa chỉ giao hàng" / "Địa chỉ" or around phone line
    let customerName = '';
    let address = '';

    const addrLabelIdx = lines.findIndex((l) =>
      /^(Địa chỉ giao hàng|Địa chỉ nhận hàng|Thông tin người nhận|Người nhận)/i.test(l)
    );
    if (addrLabelIdx >= 0) {
      const slice = lines.slice(addrLabelIdx + 1, addrLabelIdx + 6);
      const addrCandidate = slice.find(
        (l) =>
          l.length >= 12 &&
          !/(?:\+?84|0)\d{8,10}/.test(l) &&
          /(?:phường|xã|quận|huyện|tp\.|thành phố|tỉnh|đường|số|thôn|xóm|khu|chung cư|,\s*[A-ZÀ-Ỹ])/i.test(l)
      );
      if (addrCandidate) address = addrCandidate;
      const nameCandidate = slice.find(
        (l) => l !== address && !/(?:\+?84|0)\d{8,10}/.test(l) && l.length >= 2 && l.length <= 45
      );
      if (nameCandidate) customerName = nameCandidate;
    }

    if (!address && phone) {
      const phoneIdx = lines.findIndex((l) => l.replace(/[\s.\-_]/g, '').includes(phone));
      if (phoneIdx >= 0) {
        const nearby = lines.slice(Math.max(0, phoneIdx - 2), phoneIdx + 4);
        const addrCandidate = nearby.find(
          (l) =>
            l.length >= 12 &&
            !l.replace(/[\s.\-_]/g, '').includes(phone) &&
            /(?:,|phường|xã|quận|huyện|tp|tỉnh|đường)/i.test(l)
        );
        if (addrCandidate) address = addrCandidate;
        if (!customerName && phoneIdx > 0 && lines[phoneIdx - 1].length <= 45) {
          customerName = lines[phoneIdx - 1];
        }
      }
    }

    return { customerName, phone, address };
  }

  async function extractOrderDetail() {
    // Wait up to 4s for order detail content to render
    for (let i = 0; i < 8; i++) {
      const txt = document.body?.innerText || '';
      if (/SKU người bán:|Thông tin người nhận|Địa chỉ giao hàng/i.test(txt)) break;
      await sleep(500);
    }

    const clicked = clickRevealEyeIcons();
    if (clicked > 0) {
      await sleep(950);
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
