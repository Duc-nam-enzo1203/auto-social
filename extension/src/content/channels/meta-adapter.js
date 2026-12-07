/**
 * Channel DOM Adapter for Meta Business Suite Inbox (https://business.facebook.com/latest/inbox/*).
 * Implements the unified domAdapter interface expected by content.js.
 */
(function () {
  window.__AUTOTIK__ = window.__AUTOTIK__ || {};
  const ns = window.__AUTOTIK__;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function queryFirst(selectors, root = document) {
    for (const sel of selectors) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch {
        // Ignore invalid selector
      }
    }
    return null;
  }

  const DEFAULT_META_SELECTORS = {
    conversationListItems: [
      '[data-pagelet="BizP13NInboxUinifiedThreadListView"] [data-maiba-contact-id]',
      '[data-surface*="/bizweb_inbox:thread_list/thread_row"]',
      '[role="listbox"] [role="option"]',
      '[data-testid="inbox_thread_list"] [role="row"]',
    ],
    threadHeaderName: [
      '[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"] ._4ik4._4ik5',
      '[data-surface*="/lib:inbox:detail_view_header"] ._4ik4._4ik5',
      '[data-testid="thread_header"] h2',
      'div[role="main"] header h2',
    ],
    messageListContainer: [
      'div[role="region"][aria-label*="danh sách tin nhắn" i]',
      'div[role="region"][aria-label*="message" i]',
      '[data-pagelet="BizInboxDetailSectionWrapper"] [role="region"]',
      'div[role="main"] [role="grid"]',
    ],
    chatInput: [
      'div[contenteditable="true"][role="textbox"][data-lexical-editor="true"]',
      'div[contenteditable="true"][role="textbox"][aria-placeholder*="Trả lời" i]',
      'div[contenteditable="true"][role="textbox"][aria-placeholder*="Reply" i]',
      'div[contenteditable="true"][role="textbox"]',
      'div[role="main"] textarea',
    ],
    sendButton: [
      '[role="button"][aria-label="Gửi"]',
      '[role="button"][aria-label="Send"]',
      'button[aria-label="Gửi"]',
      'button[aria-label="Send"]',
    ],
  };

  let META_SELECTORS = { ...DEFAULT_META_SELECTORS };

  function setCustomSelectors(custom) {
    const source = custom?.meta && typeof custom.meta === 'object' ? custom.meta : custom;
    if (!source || typeof source !== 'object') {
      META_SELECTORS = { ...DEFAULT_META_SELECTORS };
      return;
    }
    const merged = { ...DEFAULT_META_SELECTORS };
    for (const key of Object.keys(DEFAULT_META_SELECTORS)) {
      const val = source[key];
      if (Array.isArray(val) && val.length > 0) {
        merged[key] = val;
      } else if (typeof val === 'string' && val.trim()) {
        merged[key] = val
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
    META_SELECTORS = merged;
  }

  function getUnreadConversations() {
    const results = [];
    let items = [];
    for (const sel of META_SELECTORS.conversationListItems) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) {
        items = found;
        break;
      }
    }
    for (const item of items) {
      const text = (item.innerText || '').trim();
      if (!text) continue;
      const aria = (item.getAttribute('aria-label') || '').toLowerCase();
      const hasUnreadDot = Boolean(item.querySelector('[aria-label*="chưa đọc" i], [aria-label*="unread" i]'));
      const previewEl = item.querySelector('.xr9ek0c');
      const hasBoldPreview = Boolean(
        previewEl &&
          (previewEl.classList.contains('x117nqv4') ||
            Array.from(previewEl.querySelectorAll('span, div')).some((el) => {
              const fw = Number(window.getComputedStyle(el).fontWeight) || 400;
              return fw >= 600;
            }))
      );
      if (hasUnreadDot || aria.includes('unread') || aria.includes('chưa đọc') || hasBoldPreview) {
        const titleEl = item.querySelector('[data-surface*="/lib:thread_title"]');
        const customerName = (titleEl?.innerText || text.split('\n')[0] || '').trim() || 'Khách Meta';
        results.push({ element: item, customerName });
      }
    }
    return results;
  }

  function switchToPendingMenuTabIfNeeded() {
    return false;
  }

  function extractMessages() {
    const container = queryFirst(META_SELECTORS.messageListContainer, document);
    if (!container) return [];
    const msgNodes = Array.from(container.querySelectorAll('[data-message-id]'));
    const rows = msgNodes.length > 0
      ? msgNodes
      : Array.from(container.querySelectorAll('[role="row"], [data-testid="message_row"]'));
    const messages = [];
    const parentRect = container.getBoundingClientRect();

    if (rows.length > 0) {
      for (const row of rows) {
        const textEl = row.querySelector('div[dir="auto"]') || row;
        const text = (textEl.innerText || '').replace(/\s+/g, ' ').trim();
        const img = Array.from(row.querySelectorAll('img[src^="http"]')).find(
          (i) => (i.naturalWidth || i.width || 0) >= 48 && (i.naturalHeight || i.height || 0) >= 48
        );
        const mediaUrl = img ? img.src : '';
        if (!text && !mediaUrl) continue;

        // In Meta Business Suite:
        // - Shop messages use right-aligned flex classes (.x13a6bvl / .x15zctf7) and sit on the right half.
        //   (Note: shop messages can still have a small "seen" avatar <img> underneath, so do NOT use <img> presence to mark as customer!)
        // - Customer messages use left-aligned flex (.x1nhvcw1) and sit on the left.
        const wrapper = row.closest('.x1fqp7bg') || row.parentElement;
        const hasRightFlex = Boolean(wrapper && wrapper.querySelector('.x13a6bvl, .x15zctf7'));
        const hasLeftFlex = Boolean(wrapper && wrapper.querySelector('.x1nhvcw1'));
        const rect = row.getBoundingClientRect();
        const isRightAligned = parentRect.width > 0 && rect.left - parentRect.left > parentRect.width * 0.35;
        const isShop = hasRightFlex || (!hasLeftFlex && isRightAligned);

        messages.push({
          sender: isShop ? 'shop' : 'customer',
          text,
          hasMedia: Boolean(mediaUrl),
          mediaUrl,
        });
      }
    } else {
      // Fallback for Meta BizInbox DOM without [data-message-id] or [role="row"]:
      // extract leaf div[dir="auto"] message bubbles inside the message region.
      const dirNodes = Array.from(container.querySelectorAll('div[dir="auto"]')).filter((el) => {
        if (el.querySelector('div[dir="auto"]')) return false;
        if (el.closest('[role="tooltip"], [role="banner"]')) return false;
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!t) return false;
        if (/^\d{1,2}:\d{2}$/.test(t)) return false;
        if (/^(?:đã xem|seen|đã gửi|đã nhận|đang nhập)/i.test(t) || /đã xem lúc/i.test(t)) return false;
        if (/^(?:hôm nay|hôm qua|thứ\s+\w+|cn)\s*\d{0,2}:?\d{0,2}$/i.test(t)) return false;
        if (/bạn có muốn được chỉ định|chỉ định cho tôi/i.test(t)) return false;
        return true;
      });

      for (const el of dirNodes) {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const hasRightFlex = Boolean(el.closest('.x13a6bvl, .x15zctf7'));
        const hasLeftFlex = Boolean(el.closest('.x1nhvcw1'));
        const isRightAligned = parentRect.width > 0 && rect.left - parentRect.left > parentRect.width * 0.35;
        const isShop = hasRightFlex || (!hasLeftFlex && isRightAligned);

        messages.push({
          sender: isShop ? 'shop' : 'customer',
          text,
          hasMedia: false,
          mediaUrl: '',
        });
      }
    }
    return messages.slice(-30);
  }

  function extractPhoneAndAddressFromMessages(messages = []) {
    const customerTexts = messages
      .filter((m) => m.sender === 'customer')
      .map((m) => m.text || '')
      .join('\n');

    const phoneMatch = customerTexts.match(/(?:\+?84|0)(?:[\s.\-_]*\d){8,10}/);
    const phone = phoneMatch ? phoneMatch[0].replace(/[\s.\-_]/g, '') : '';

    const addrLine =
      customerTexts
        .split('\n')
        .map((l) => l.trim())
        .find((l) => /(?:địa chỉ|số\s+\d+|phường|xã|quận|huyện|tp\.|thành phố|tỉnh)/i.test(l) && l.length > 10) ||
      '';

    return { phone, address: addrLine };
  }

  function extractAdBannerContext() {
    const banner = document.querySelector('[data-pagelet="BizInboxDetailViewBannerSectionWrapper"]');
    if (!banner) return '';

    const candidates = Array.from(banner.querySelectorAll('div[style*="-webkit-line-clamp"]'))
      .map((el) => (el.innerText || el.textContent || '').trim())
      .filter((t) => t && !/Đoạn chat này chứa tin trả lời quảng cáo/i.test(t) && t !== 'Xem quảng cáo');

    let adText = candidates.find((t) => t.length > 5) || '';
    if (!adText) {
      const rawLines = (banner.innerText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/Đoạn chat này chứa tin trả lời quảng cáo/i.test(l) && l !== 'Xem quảng cáo');
      adText = rawLines.join('\n').trim();
    }

    if (!adText) return '';
    return `=== SẢN PHẨM TỪ QUẢNG CÁO META ===\n${adText}`;
  }

  function getActiveConversation() {
    const headerEl = queryFirst(META_SELECTORS.threadHeaderName, document);
    const customerName = (headerEl?.innerText || '').trim() || 'Khách Meta';
    const messages = extractMessages();
    const lastMsg = messages[messages.length - 1] || null;
    const lastSenderIsCustomer = lastMsg?.sender === 'customer';
    const lastCustomerMessage = lastSenderIsCustomer ? lastMsg.text || '' : '';
    const hasMediaOnly = Boolean(lastSenderIsCustomer && !lastCustomerMessage && lastMsg?.hasMedia);
    const hasTrailingMedia = Boolean(lastSenderIsCustomer && lastMsg?.hasMedia);

    const urlParams = new URLSearchParams(window.location.search);
    const selectedId = urlParams.get('selected_item_id') || urlParams.get('asset_id') || '';
    const customerId = selectedId || `meta_${customerName.toLowerCase().replace(/\s+/g, '_')}`;
    const conversationId = `meta_${selectedId || customerId}`;

    const { phone, address } = extractPhoneAndAddressFromMessages(messages);
    const adProductContext = extractAdBannerContext();
    const imageUrls = messages
      .slice(-4)
      .filter((m) => m.sender === 'customer' && m.mediaUrl)
      .slice(-2)
      .map((m) => m.mediaUrl);

    return {
      channel: 'meta',
      conversationId,
      customerId,
      customerName,
      phone,
      address,
      messages,
      lastSenderIsCustomer,
      lastCustomerMessage,
      hasMediaOnly,
      hasTrailingMedia,
      imageUrls,
      isUnreplied: Boolean(lastSenderIsCustomer),
      productContext: adProductContext,
      orderContext: '',
    };
  }

  function getConversationSnapshot() {
    const headerEl = queryFirst(META_SELECTORS.threadHeaderName, document);
    const customerName = (headerEl?.innerText || '').trim().toLowerCase();
    const msgs = extractMessages();
    const last = msgs[msgs.length - 1];
    return {
      customerName,
      messagesSignature: `${msgs.length}::${last?.text || ''}`,
      orderSignature: '',
    };
  }

  function getChatInputValue() {
    const inputEl = queryFirst(META_SELECTORS.chatInput, document);
    if (!inputEl) return '';
    return String(inputEl.value ?? inputEl.textContent ?? '');
  }

  async function waitForConversationSwitch(prevSnapshotOrName, timeoutMs = 4000) {
    const start = Date.now();
    const prevName =
      typeof prevSnapshotOrName === 'string'
        ? prevSnapshotOrName.toLowerCase()
        : prevSnapshotOrName?.customerName || '';
    while (Date.now() - start < timeoutMs) {
      await sleep(180);
      const snap = getConversationSnapshot();
      if (snap.customerName && snap.customerName !== prevName) {
        return true;
      }
    }
    return false;
  }

  function fillChatInput(text) {
    const inputEl = queryFirst(META_SELECTORS.chatInput, document);
    if (!inputEl) {
      return { ok: false, error: 'Không tìm thấy ô nhập tin nhắn Meta.' };
    }
    inputEl.focus();
    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      inputEl.value = text;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // Lexical editor natively handles execCommand('insertText'); dispatching an extra InputEvent with `data` duplicates text.
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    }
    return { ok: true };
  }

  async function attachImages(attachments = []) {
    if (!Array.isArray(attachments) || attachments.length === 0) return { ok: true, count: 0 };
    try {
      const dt = new DataTransfer();
      for (const att of attachments) {
        if (!att?.dataUrl) continue;
        const resp = await fetch(att.dataUrl);
        const blob = await resp.blob();
        const file = new File([blob], att.fileName || 'product.jpg', { type: att.mimeType || blob.type || 'image/jpeg' });
        dt.items.add(file);
      }
      if (dt.files.length === 0) return { ok: false, count: 0 };

      const fileInput =
        document.querySelector('div[role="main"] input[type="file"][accept*="image"]') ||
        document.querySelector('input[type="file"][accept*="image"]') ||
        document.querySelector('div[role="main"] input[type="file"]');
      if (fileInput) {
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, count: dt.files.length };
      }

      const inputEl = queryFirst(META_SELECTORS.chatInput, document);
      if (inputEl) {
        inputEl.focus();
        inputEl.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
        return { ok: true, count: dt.files.length };
      }
      return { ok: false, count: 0 };
    } catch {
      return { ok: false, count: 0 };
    }
  }

  function clickSendButton() {
    const btn = queryFirst(META_SELECTORS.sendButton, document);
    if (btn) {
      btn.click();
      return { ok: true };
    }
    const inputEl = queryFirst(META_SELECTORS.chatInput, document);
    if (inputEl) {
      inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      return { ok: true };
    }
    return { ok: false, error: 'Không tìm thấy nút Gửi trên Meta.' };
  }

  function starActiveConversation() {
    return { ok: false, alreadyStarred: false };
  }

  function diagnoseSelectors() {
    const report = {};
    for (const [key, sels] of Object.entries(META_SELECTORS)) {
      let total = 0;
      for (const sel of sels) {
        try {
          const list = document.querySelectorAll(sel);
          if (list.length > 0) {
            total = list.length;
            break;
          }
        } catch {
          // Ignore invalid selector
        }
      }
      report[key] = { matched: total > 0, count: total };
    }
    return report;
  }

  ns.domAdapter = {
    setCustomSelectors,
    getUnreadConversations,
    switchToPendingMenuTabIfNeeded,
    getActiveConversation,
    getConversationSnapshot,
    getChatInputValue,
    waitForConversationSwitch,
    fillChatInput,
    attachImages,
    clickSendButton,
    starActiveConversation,
    diagnoseSelectors,
  };
})();
