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

  const META_SELECTORS = {
    conversationListItems: [
      '[role="listbox"] [role="option"]',
      '[data-testid="inbox_thread_list"] [role="row"]',
      'div[aria-label*="Cuộc trò chuyện" i] [role="button"]',
      'div[aria-label*="Conversations" i] [role="button"]',
    ],
    threadHeaderName: [
      '[data-testid="thread_header"] h2',
      '[data-testid="thread_header"] span[dir="auto"]',
      'div[role="main"] header h2',
      'div[role="main"] h2',
    ],
    messageListContainer: [
      'div[role="main"] [role="grid"]',
      'div[role="main"] [data-testid="message_list"]',
      'div[role="main"] [aria-label*="Tin nhắn" i]',
      'div[role="main"] [aria-label*="Messages" i]',
    ],
    chatInput: [
      'div[role="main"] div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][aria-label*="Nhắn tin" i]',
      'div[contenteditable="true"][aria-label*="Message" i]',
      'div[role="main"] textarea',
    ],
    sendButton: [
      'div[role="main"] button[aria-label*="Gửi" i]',
      'div[role="main"] button[aria-label*="Send" i]',
      'div[role="main"] [role="button"][aria-label*="Gửi" i]',
      'div[role="main"] [role="button"][aria-label*="Send" i]',
    ],
  };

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
      const hasBold = Array.from(item.querySelectorAll('span, div')).some((el) => {
        const fw = Number(window.getComputedStyle(el).fontWeight) || 400;
        return fw >= 600;
      });
      if (hasUnreadDot || aria.includes('unread') || aria.includes('chưa đọc') || hasBold) {
        const customerName = text.split('\n')[0]?.trim() || 'Khách Meta';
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
    const rows = Array.from(container.querySelectorAll('[role="row"], [data-testid="message_row"]'));
    const messages = [];

    for (const row of rows) {
      const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
      const img = row.querySelector('img[src^="http"]');
      const mediaUrl = img ? img.src : '';
      if (!text && !mediaUrl) continue;

      // Determine sender by alignment / bounding box relative to container
      const rect = row.getBoundingClientRect();
      const parentRect = container.getBoundingClientRect();
      const isRightAligned = parentRect.width > 0 && rect.left - parentRect.left > parentRect.width * 0.35;
      const sender = isRightAligned ? 'shop' : 'customer';

      messages.push({
        sender,
        text,
        hasMedia: Boolean(mediaUrl),
        mediaUrl,
      });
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
      productContext: '',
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

  async function fillChatInput(text) {
    const inputEl = queryFirst(META_SELECTORS.chatInput, document);
    if (!inputEl) return false;
    inputEl.focus();
    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      inputEl.value = text;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
      inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
    }
    return true;
  }

  async function clickSendButton() {
    const btn = queryFirst(META_SELECTORS.sendButton, document);
    if (btn) {
      btn.click();
      return true;
    }
    const inputEl = queryFirst(META_SELECTORS.chatInput, document);
    if (inputEl) {
      inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      return true;
    }
    return false;
  }

  async function starActiveConversation() {
    return false;
  }

  function diagnoseSelectors() {
    const report = {};
    for (const [key, sels] of Object.entries(META_SELECTORS)) {
      const el = queryFirst(sels, document);
      report[key] = { found: Boolean(el), count: el ? 1 : 0 };
    }
    return report;
  }

  ns.domAdapter = {
    setCustomSelectors: () => {},
    getUnreadConversations,
    switchToPendingMenuTabIfNeeded,
    getActiveConversation,
    getConversationSnapshot,
    getChatInputValue,
    waitForConversationSwitch,
    fillChatInput,
    clickSendButton,
    starActiveConversation,
    diagnoseSelectors,
  };
})();
