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
    const titleEl = Array.from(document.querySelectorAll('div, span, h2, h3')).find((el) =>
      /^(Chi tiết khách hàng|Thông tin khách hàng)$/i.test((el.textContent || '').trim())
    );
    if (titleEl) {
      let cur = titleEl.parentElement;
      for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
        const txt = cur.innerText || '';
        if (/Địa chỉ giao hàng|Địa chỉ nhận hàng|Tên người dùng/i.test(txt)) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return titleEl.closest('[class*="_card_"], [class*="card"]') || titleEl.parentElement?.parentElement || null;
    }
    const addrEl = Array.from(document.querySelectorAll('div, span')).find((el) =>
      /^(Địa chỉ giao hàng|Địa chỉ nhận hàng)$/i.test((el.textContent || '').trim())
    );
    return addrEl ? addrEl.parentElement?.parentElement || addrEl.parentElement : null;
  }

  async function clickRevealEyeIcons() {
    let clicked = 0;
    const scope = getCustomerCard() || document;
    // Only click INVISIBLE / CLOSED eye icons (never click close_phone_plaintext!)
    const candidates = Array.from(
      scope.querySelectorAll(
        'svg.arco-icon-eye_invisible, [data-log_click_for="open_phone_plaintext"], [data-log_click_for*="open_" i][data-log_click_for*="plaintext" i], svg[class*="eye_invisible" i], svg[class*="eye-off" i]'
      )
    );
    const seenTargets = new Set();
    for (const el of candidates) {
      if (el.closest('.p-image-img-mask, .p-image-img-wrapper')) continue;
      const logAttr = (el.getAttribute('data-log_click_for') || '').toLowerCase();
      if (logAttr.includes('close')) continue;
      const target = el.closest('[data-log_click_for], button, [role="button"], span[tabindex], a') || el;
      if (seenTargets.has(target)) continue;
      seenTargets.add(target);
      try {
        if (typeof target.click === 'function') {
          target.click();
        } else {
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        }
        clicked++;
        await sleep(150);
      } catch {
        // Ignore click error
      }
    }
    return clicked;
  }

  function normalizeVnPhone(raw) {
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

  function extractAllProductItems() {
    const skuEls = Array.from(document.querySelectorAll('div, span')).filter((el) => {
      const txt = (el.textContent || '').trim();
      if (!/^SKU người bán:/i.test(txt)) return false;
      // Keep leaf-most SKU elements so outer wrapper divs aren't matched
      return !Array.from(el.children).some((c) => /^SKU người bán:/i.test((c.textContent || '').trim()));
    });
    const items = [];
    const seen = new Set();

    for (const skuLine of skuEls) {
      let card = null;
      let cur = skuLine.parentElement;
      for (let i = 0; i < 4 && cur && cur !== document.body; i++) {
        if (/₫/.test(cur.innerText || '')) {
          card = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (!card) card = skuLine.parentElement?.parentElement || null;
      if (!card) continue;

      const directSku = (skuLine.textContent || '')
        .replace(/^SKU người bán:\s*/i, '')
        .replace(/\s*[\d.,]+\s*₫.*$/i, '')
        .split('\n')[0]
        .trim();

      const rawCardText = card.innerText || '';
      const lines = rawCardText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const name = lines[0] || '';
      const skuText = lines.find((l) => /^SKU người bán:/i.test(l)) || '';
      const inlineSkuMatch = rawCardText.match(/SKU người bán:\s*([^\n₫]+)/i);
      const cleanSku =
        directSku ||
        skuText.replace(/^SKU người bán:\s*/i, '').trim() ||
        (inlineSkuMatch ? inlineSkuMatch[1].trim() : '');
      const qtyText = lines.find((l) => /₫\s*x\s*\d+/i.test(l)) || '';
      const variant = lines.find((l) => l !== name && l !== skuText && l !== qtyText && l.length <= 45) || '';
      const spec = cleanSku || [name, variant].filter(Boolean).join(' · ');
      const dedupKey = `${spec}::${variant}::${name}`;
      if (!spec || seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      items.push({ spec, name, sku: cleanSku, variant });
    }

    if (items.length === 0) {
      const bodyText = document.body?.innerText || '';
      const m = bodyText.match(/SKU người bán:\s*([^\n]+)/i);
      if (m) {
        const spec = m[1].trim();
        items.push({ spec, name: '', sku: spec, variant: '' });
      }
    }
    return items;
  }

  function extractProductSummary() {
    const items = extractAllProductItems();
    return items[0]?.spec || '';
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
        .filter((l) => l && !/\*{3,}/.test(l) && !/^(?:\(\+?84\)|\+?84|0)[\d*\s.\-_()]{6,}$/.test(l));
      address = rawAddrLines.join('\n').trim();
    } else {
      const fallbackAddr = addrLines.filter(
        (l) =>
          l.length >= 10 &&
          !/\*{3,}/.test(l) &&
          !/^(?:\(\+?84\)|\+?84|0)[\d*\s.\-_()]{6,}$/.test(l) &&
          !/(Chi tiết khách hàng|Tên người dùng|Địa chỉ giao hàng|Địa chỉ nhận hàng)/i.test(l) &&
          (/(?:,|phường|xã|quận|huyện|tp|tỉnh|việt nam)/i.test(l) || addrLines.indexOf(l) >= 1)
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
    // Wait up to 6s specifically for "Chi tiết khách hàng" & "Địa chỉ giao hàng" to render
    for (let i = 0; i < 12; i++) {
      const card = getCustomerCard();
      if (card && /Địa chỉ giao hàng|Địa chỉ nhận hàng/i.test(card.innerText || '')) break;
      await sleep(500);
    }

    // Click each closed-eye icon once per attempt and wait until masked asterisks unmask
    for (let attempt = 0; attempt < 2; attempt++) {
      const clicked = await clickRevealEyeIcons();
      if (clicked === 0) break;
      for (let w = 0; w < 14; w++) {
        await sleep(250);
        const card = getCustomerCard();
        const cardText = card?.innerText || '';
        const hasVisibleEye = Boolean(card && card.querySelector('svg.arco-icon-eye_invisible, svg[class*="eye_invisible" i]'));
        if (!hasVisibleEye && !/\*{4,}/.test(cardText)) break;
      }
      const cardTextNow = getCustomerCard()?.innerText || '';
      if (!/\*{4,}/.test(cardTextNow)) break;
    }

    const urlParams = new URLSearchParams(window.location.search);
    const orderId =
      urlParams.get('order_no') ||
      document.querySelector('[data-log_main_order_id]')?.getAttribute('data-log_main_order_id') ||
      '';
    const items = extractAllProductItems();
    const itemSpec = items[0]?.spec || '';
    const { customerName, phone, address } = extractBuyerInfo();
    const deliveredDate = await extractDeliveredDateFromLogisticsDrawer().catch(() => '');

    return {
      orderId,
      customerName,
      phone,
      address,
      itemSpec,
      items,
      deliveredDate,
    };
  }

  function findLogisticsDrawer() {
    const titleEl = document.querySelector('#p-drawer-title');
    if (titleEl && /Thông tin kho vận/i.test(titleEl.textContent || '')) {
      return titleEl.closest('.p-drawer, [role="dialog"]') || titleEl.parentElement?.parentElement?.parentElement || null;
    }
    return null;
  }

  async function extractDeliveredDateFromLogisticsDrawer() {
    let drawer = findLogisticsDrawer();
    if (!drawer) {
      const btn =
        Array.from(document.querySelectorAll('button')).find((b) =>
          /Thông tin kho vận/i.test(b.textContent || '')
        ) || document.querySelector('svg.arco-icon-shipping')?.closest('button');
      if (!btn) return '';
      if (typeof btn.click === 'function') {
        btn.click();
      } else {
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      }
      for (let i = 0; i < 16; i++) {
        await sleep(250);
        drawer = findLogisticsDrawer();
        if (drawer && drawer.querySelector('[role="list"] [role="listitem"]')) break;
      }
    }
    if (!drawer) return '';

    let deliveredDate = '';
    const items = Array.from(drawer.querySelectorAll('[role="list"] [role="listitem"]'));
    for (const item of items) {
      const text = (item.innerText || item.textContent || '').replace(/\s+/g, ' ').trim();
      if (/(đã được giao|giao hàng thành công|ký nhận|đã giao thành công)/i.test(text)) {
        const m = text.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
        if (m) {
          deliveredDate = m[1];
          break;
        }
      }
    }

    const closeBtn =
      drawer.querySelector('.p-drawer-close-icon') ||
      drawer.querySelector('svg.arco-icon-close')?.closest('span, button');
    if (closeBtn && typeof closeBtn.click === 'function') {
      try {
        closeBtn.click();
      } catch {
        // ignore close failure
      }
    }

    return deliveredDate;
  }

  async function openCustomerChat() {
    let chatBtn = null;
    for (let i = 0; i < 16; i++) {
      chatBtn =
        document.querySelector('[data-tid="im.action.order_detail_entrance"]') ||
        document.querySelector('svg.arco-icon-contact')?.closest('span, button, a, div');
      if (chatBtn) break;
      await sleep(500);
    }
    if (!chatBtn) {
      return { ok: false, error: 'Không tìm thấy nút Chat trên trang chi tiết đơn hàng.' };
    }

    const urlParams = new URLSearchParams(window.location.search);
    const orderId = urlParams.get('order_no') || '';
    const { customerName } = extractBuyerInfo();
    const itemSpec = extractProductSummary();

    if (typeof chatBtn.click === 'function') {
      chatBtn.click();
    } else {
      chatBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }

    await sleep(300);
    const sidePanel = document.querySelector('#workbench-side-panel-root');
    const sidePanelOpened = Boolean(sidePanel && sidePanel.getAttribute('data-side-panel-mode') === 'open');

    return { ok: true, clicked: true, orderId, customerName, itemSpec, sidePanelOpened };
  }

  function diagnoseOrderDetailSelectors() {
    const card = getCustomerCard();
    const chatEl =
      document.querySelector('[data-tid="im.action.order_detail_entrance"]') ||
      document.querySelector('svg.arco-icon-contact');
    const eyeEls = document.querySelectorAll(
      'svg.arco-icon-eye_invisible, [data-log_click_for="open_phone_plaintext"]'
    );
    const skuEl = Array.from(document.querySelectorAll('div, span')).find((el) =>
      /^SKU người bán:/i.test((el.textContent || '').trim())
    );
    return {
      orderDetailCustomerCard: { matched: Boolean(card), count: card ? 1 : 0 },
      orderDetailChatBtn: { matched: Boolean(chatEl), count: chatEl ? 1 : 0 },
      orderDetailEyeReveal: { matched: eyeEls.length > 0, count: eyeEls.length },
      orderDetailSkuLine: { matched: Boolean(skuEl), count: skuEl ? 1 : 0 },
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'TIKTOK_EXTRACT_ORDER_DETAIL') {
      extractOrderDetail()
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
    if (message?.type === 'TIKTOK_EXTRACT_DELIVERED_DATE') {
      extractDeliveredDateFromLogisticsDrawer()
        .then((deliveredDate) => sendResponse({ ok: true, result: { deliveredDate } }))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
    if (message?.type === 'TIKTOK_OPEN_CUSTOMER_CHAT') {
      openCustomerChat()
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
    if (message?.type === 'TIKTOK_DIAGNOSE_ORDER_DETAIL') {
      sendResponse({ ok: true, report: diagnoseOrderDetailSelectors() });
      return true;
    }
    return false;
  });
})();
