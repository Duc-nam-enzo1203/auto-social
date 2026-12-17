/**
 * Content Script for TikTok Shop Seller Center.
 * Coordinates DOM observation, unread conversation scanning, auto-send/copilot, and floating UI.
 */
(function () {
  const ns = window.__AUTOTIK__;
  if (!ns || !ns.domAdapter) return;

  const { domAdapter } = ns;
  const SETTINGS_KEY = 'autotik_settings';
  const SELECTORS_KEY = 'autotik_custom_selectors';

  const isMetaPage = location.hostname.includes('business.facebook.com');

  let settings = {
    enabled: false,
    mode: 'copilot',
    tiktokMode: 'copilot',
    metaMode: 'copilot',
    autoScanUnread: true,
    onlyReplyUnreplied: true,
    learnUserStyle: true,
    scanIntervalMs: 4000,
    minDelayMs: 1800,
    maxDelayMs: 3800,
  };

  function getEffectiveMode() {
    return isMetaPage
      ? settings.metaMode || settings.mode || 'copilot'
      : settings.tiktokMode || settings.mode || 'copilot';
  }

  let isProcessing = false;
  let scanTimer = null;
  let toastTimer = null;
  let lastLearnedSignature = '';
  let pendingCopilotDraft = null;
  const sessionSkippedUnread = new Map(); // conversationId -> timestamp (60s TTL)
  const SKIP_TTL_MS = 60000;

  function markSkippedUnread(id, customerName = '') {
    const now = Date.now();
    if (id) sessionSkippedUnread.set(id, now);
    const cleanName = String(customerName || '').trim().toLowerCase();
    if (cleanName) sessionSkippedUnread.set(`name:${cleanName}`, now);
  }

  function isSkippedUnread(id, customerName = '') {
    const now = Date.now();
    const checkKey = (k) => {
      if (!k) return false;
      const ts = sessionSkippedUnread.get(k);
      if (!ts) return false;
      if (now - ts > SKIP_TTL_MS) {
        sessionSkippedUnread.delete(k);
        return false;
      }
      return true;
    };
    const cleanName = String(customerName || '').trim().toLowerCase();
    return checkKey(id) || (cleanName ? checkKey(`name:${cleanName}`) : false);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomDelay(min, max) {
    const low = Math.max(500, Number(min) || 1500);
    const high = Math.max(low, Number(max) || 3500);
    return Math.floor(Math.random() * (high - low + 1)) + low;
  }

  function showToast(message, isHandoff = false) {
    let toast = document.getElementById('autotik-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'autotik-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.toggle('is-handoff', Boolean(isHandoff));
    toast.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.style.display = 'none';
    }, 5000);
  }

  function isContextInvalidatedError(err) {
    if (!chrome?.runtime?.id) return true;
    const msg = String(err?.message || err || '');
    return (
      msg.includes('Extension context invalidated') ||
      msg.includes("reading 'sendMessage'") ||
      msg.includes("reading 'get'")
    );
  }

  function handleInvalidatedContext() {
    if (scanTimer) {
      clearInterval(scanTimer);
      scanTimer = null;
    }
    showToast('🔄 Extension AutoSocial vừa được cập nhật/reload. Hãy bấm F5 tải lại trang này!', true);
  }

  function renderFloatingWidget() {
    let widget = document.getElementById('autotik-floating-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'autotik-floating-widget';
      widget.innerHTML = `
        <span class="autotik-dot" title="Trạng thái AutoSocial"></span>
        <span style="font-weight:700;letter-spacing:0.2px;">AutoSocial</span>
        <span id="autotik-mode-badge">Copilot</span>
        <button id="autotik-toggle-btn" class="autotik-btn" type="button">Đang tắt</button>
        <button id="autotik-panel-btn" class="autotik-btn" type="button">Mở Panel</button>
      `;
      document.body.appendChild(widget);

      widget.querySelector('#autotik-toggle-btn').addEventListener('click', async () => {
        try {
          const nextEnabled = !settings.enabled;
          const data = await chrome.storage.local.get(SETTINGS_KEY);
          const current = data[SETTINGS_KEY] || {};
          await chrome.storage.local.set({
            [SETTINGS_KEY]: { ...current, enabled: nextEnabled },
          });
        } catch (err) {
          if (isContextInvalidatedError(err)) handleInvalidatedContext();
        }
      });

      widget.querySelector('#autotik-panel-btn').addEventListener('click', () => {
        try {
          chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' }).catch((err) => {
            if (isContextInvalidatedError(err)) handleInvalidatedContext();
          });
        } catch (err) {
          if (isContextInvalidatedError(err)) handleInvalidatedContext();
        }
      });
    }

    widget.classList.toggle('is-enabled', Boolean(settings.enabled));
    const toggleBtn = widget.querySelector('#autotik-toggle-btn');
    const modeBadge = widget.querySelector('#autotik-mode-badge');
    if (toggleBtn) {
      toggleBtn.textContent = settings.enabled ? 'Đang BẬT' : 'Đang TẮT';
    }
    if (modeBadge) {
      modeBadge.textContent = getEffectiveMode() === 'auto' ? 'Auto-send' : 'Copilot';
    }
  }

  async function processActiveThread(force = false) {
    const conv = domAdapter.getActiveConversation();
    if (!conv) return false;

    // Auto-learn staff reply style from open conversations
    if (settings.learnUserStyle !== false && conv.messages.length >= 2) {
      const sig = `${conv.conversationId}:${conv.messages.length}`;
      if (sig !== lastLearnedSignature) {
        lastLearnedSignature = sig;
        chrome.runtime
          .sendMessage({ type: 'LEARN_STYLE', payload: { messages: conv.messages } })
          .catch(() => { });
      }
    }

    if (!conv.lastSenderIsCustomer) {
      markSkippedUnread(conv.conversationId, conv.customerName);
      return false;
    }

    if (!force && settings.onlyReplyUnreplied !== false && !conv.isUnreplied) {
      markSkippedUnread(conv.conversationId, conv.customerName);
      return false;
    }

    const res = await chrome.runtime.sendMessage({
      type: 'PROCESS_CONVERSATION',
      payload: {
        channel: conv.channel || 'tiktok',
        conversationId: conv.conversationId,
        customerId: conv.customerId || '',
        customerName: conv.customerName,
        phone: conv.phone || '',
        address: conv.address || '',
        messages: conv.messages,
        lastCustomerMessage: conv.lastCustomerMessage,
        hasMediaOnly: conv.hasMediaOnly,
        hasTrailingMedia: conv.hasTrailingMedia,
        imageUrls: conv.imageUrls || [],
        isUnreplied: conv.isUnreplied,
        force,
        productContext: conv.productContext,
        orderContext: conv.orderContext,
        orders: conv.orders || [],
      },
    });

    if (res) {
      console.info('[AutoTik]', conv.customerName, res.action, res.reason || res.source || '');
    }

    if (!res || res.action === 'skip') {
      markSkippedUnread(conv?.conversationId, conv?.customerName);
      return false;
    }

    if (res.action === 'handoff') {
      markSkippedUnread(conv?.conversationId, conv?.customerName);
      showToast(`⚠️ Cần nhân viên (${conv.customerName}): ${res.reason}`, true);
      // In auto-scan mode, return false so scanCycle immediately advances to the next unread chat
      return !(settings.autoScanUnread && getEffectiveMode() === 'auto');
    }

    if (res.action === 'error') {
      markSkippedUnread(conv?.conversationId, conv?.customerName);
      showToast(`❌ Lỗi AutoSocial: ${res.error}`, true);
      return false;
    }

    if (res.action === 'reply' && res.replyText) {
      if (getEffectiveMode() === 'auto') {
        const delay = randomDelay(settings.minDelayMs, settings.maxDelayMs);
        showToast(`⏳ Đang soạn trả lời ${conv.customerName} (${res.source})...`);
        await sleep(delay);

        // Re-check enabled state & active conversation after delay (prevents sending to wrong customer)
        if (!settings.enabled) return false;
        const currentConv = domAdapter.getActiveConversation();
        const sameConversation =
          currentConv &&
          (currentConv.conversationId === conv.conversationId ||
            (currentConv.customerName &&
              conv.customerName &&
              currentConv.customerName.trim().toLowerCase() === conv.customerName.trim().toLowerCase()));
        if (!sameConversation) {
          showToast(`⏭️ Đã chuyển sang hội thoại khác, hủy gửi nhầm cho ${conv.customerName}.`);
          return false;
        }
        if (domAdapter.getChatInputValue().trim().length > 0) {
          showToast(`⏭️ Ô chat đang có nội dung nháp, không ghi đè.`);
          return false;
        }

        if (Array.isArray(res.attachments) && res.attachments.length > 0 && typeof domAdapter.attachImages === 'function') {
          await domAdapter.attachImages(res.attachments).catch(() => {});
          await sleep(700);
        }

        const fillRes = domAdapter.fillChatInput(res.replyText);
        if (!fillRes.ok) {
          console.warn('[AutoTik] fillChatInput failed:', fillRes.error);
          showToast(`❌ ${fillRes.error}`, true);
          await sleep(1200);
          return false;
        }
        await sleep(350);
        const sendRes = domAdapter.clickSendButton();
        if (!sendRes.ok) {
          console.warn('[AutoTik] clickSendButton failed:', sendRes.error);
          showToast(`❌ ${sendRes.error}`, true);
          await sleep(1200);
          return false;
        }

        // Confirm send success so service worker marks processed & logs
        await chrome.runtime
          .sendMessage({
            type: 'CONFIRM_REPLY_SENT',
            payload: {
              conversationId: res.conversationId,
              messageHash: res.messageHash,
              logEntry: res.logEntry,
            },
          })
          .catch(() => { });

        let starNote = '';
        if (res.shouldStar) {
          await sleep(300);
          const starRes = domAdapter.starActiveConversation();
          if (starRes.ok) {
            starNote = starRes.alreadyStarred ? ' (đã có sao)' : ' ⭐ Đã gắn sao';
          }
        }
        showToast(`✅ Đã tự động trả lời ${conv.customerName} (${res.source})${starNote}`);
        return true;
      } else {
        // Copilot mode: don't overwrite if staff is already typing
        if (domAdapter.getChatInputValue().trim().length > 0) {
          return false;
        }
        const fillRes = domAdapter.fillChatInput(res.replyText);
        if (fillRes.ok) {
          let attachNote = '';
          if (Array.isArray(res.attachments) && res.attachments.length > 0 && typeof domAdapter.attachImages === 'function') {
            const attRes = await domAdapter.attachImages(res.attachments).catch(() => ({ ok: false, count: 0 }));
            if (attRes?.ok && attRes.count > 0) attachNote = ` + ${attRes.count} ảnh SP`;
          }
          pendingCopilotDraft = {
            conversationId: conv.conversationId,
            customerText: conv.lastCustomerMessage,
            suggestedText: res.replyText.trim(),
          };
          await chrome.runtime
            .sendMessage({
              type: 'CONFIRM_REPLY_SENT',
              payload: {
                conversationId: res.conversationId,
                messageHash: res.messageHash,
                logEntry: res.logEntry,
              },
            })
            .catch(() => { });
          if (res.shouldStar) {
            domAdapter.starActiveConversation();
          }
          showToast(`💡 Copilot đã điền gợi ý (${res.source}${attachNote}) cho ${conv.customerName}. Hãy kiểm tra và bấm Gửi!`);
        } else {
          showToast(`❌ ${fillRes.error}`, true);
        }
        return true;
      }
    }

    return false;
  }

  async function scanCycle(force = false) {
    if (!chrome?.runtime?.id) {
      handleInvalidatedContext();
      return;
    }
    if (isProcessing) return;
    if (!settings.enabled) {
      // Passive style learning even when AutoTik auto-reply is turned OFF
      if (settings.learnUserStyle !== false) {
        try {
          const conv = domAdapter.getActiveConversation();
          if (conv && conv.messages.length >= 2) {
            const sig = `${conv.conversationId}:${conv.messages.length}`;
            if (sig !== lastLearnedSignature) {
              lastLearnedSignature = sig;
              chrome.runtime
                .sendMessage({ type: 'LEARN_STYLE', payload: { messages: conv.messages } })
                .catch(() => { });
            }
          }
        } catch (err) {
          if (isContextInvalidatedError(err)) handleInvalidatedContext();
        }
      }
      return;
    }
    isProcessing = true;

    try {
      const handledActive = await processActiveThread(force);
      if (handledActive) {
        return;
      }

      if (settings.autoScanUnread && getEffectiveMode() === 'auto') {
        let foundNext = false;
        for (let attempt = 0; attempt < 15; attempt++) {
          const activeConv = domAdapter.getActiveConversation();
          const activeName = (activeConv?.customerName || '').trim().toLowerCase();
          const unreadList = domAdapter.getUnreadConversations();
          const nextUnread = unreadList.find(
            (u) =>
              !isSkippedUnread(u.conversationId, u.customerName) &&
              u.conversationId !== activeConv?.conversationId &&
              (!activeName || (u.customerName || '').trim().toLowerCase() !== activeName)
          );
          if (!nextUnread || !nextUnread.element) break;

          foundNext = true;
          const prevSnap = domAdapter.getConversationSnapshot();
          nextUnread.element.click();
          const switched = await domAdapter.waitForConversationSwitch(prevSnap, 4500);
          if (!switched) {
            markSkippedUnread(nextUnread.conversationId, nextUnread.customerName);
            continue;
          }
          const handledNext = await processActiveThread();
          if (!handledNext) {
            markSkippedUnread(nextUnread.conversationId, nextUnread.customerName);
          } else {
            break;
          }
        }
        if (!foundNext) {
          // If current list has no pending items, check "Chưa trả lời" / "Chưa đọc" menu tabs
          domAdapter.switchToPendingMenuTabIfNeeded();
        }
      }
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (isContextInvalidatedError(err)) {
        handleInvalidatedContext();
      } else if (
        msg.includes('message channel closed') ||
        msg.includes('Receiving end does not exist')
      ) {
        console.debug('[AutoTik] Transient MV3 message channel closed, will retry next cycle.');
      } else {
        console.warn('[AutoTik] scanCycle error:', err);
      }
    } finally {
      isProcessing = false;
    }
  }

  function restartScanner() {
    if (scanTimer) {
      clearInterval(scanTimer);
      scanTimer = null;
    }
    if (settings.enabled || settings.learnUserStyle !== false) {
      const interval = Math.max(2000, Number(settings.scanIntervalMs) || 4000);
      scanTimer = setInterval(scanCycle, interval);
    }
  }

  async function init() {
    try {
      const data = await chrome.storage.local.get([SETTINGS_KEY, SELECTORS_KEY]);
      if (data[SETTINGS_KEY]) {
        settings = { ...settings, ...data[SETTINGS_KEY] };
      }
      if (data[SELECTORS_KEY]) {
        domAdapter.setCustomSelectors(data[SELECTORS_KEY]);
      }

      renderFloatingWidget();
      restartScanner();

      // Track Copilot accept vs edit feedback when staff sends a message manually
      document.addEventListener(
        'click',
        (ev) => {
          if (!pendingCopilotDraft) return;
          const sendBtn = ev.target?.closest?.('button[data-testid="chat.chatroom.send_message_btn"], [data-testid="send-button"], button[class*="send" i]');
          if (!sendBtn) return;
          const currentDraft = domAdapter.getChatInputValue().trim();
          if (!currentDraft) return;
          const draft = pendingCopilotDraft;
          pendingCopilotDraft = null;
          const kind = currentDraft === draft.suggestedText ? 'accepted' : 'edited';
          chrome.runtime
            .sendMessage({
              type: 'COPILOT_FEEDBACK',
              payload: { kind, customerText: draft.customerText, editedText: currentDraft },
            })
            .catch(() => {});
        },
        true
      );

      chrome.storage.onChanged.addListener((changes, area) => {
        try {
          if (area !== 'local') return;
          if (changes[SETTINGS_KEY]) {
            settings = { ...settings, ...(changes[SETTINGS_KEY].newValue || {}) };
            renderFloatingWidget();
            restartScanner();
          }
          if (changes[SELECTORS_KEY]) {
            domAdapter.setCustomSelectors(changes[SELECTORS_KEY].newValue || null);
          }
        } catch (err) {
          if (isContextInvalidatedError(err)) handleInvalidatedContext();
        }
      });

      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        try {
          if (msg?.type === 'DIAGNOSE_SELECTORS') {
            const report = domAdapter.diagnoseSelectors();
            if (!isMetaPage && location.pathname.startsWith('/order')) {
              const searchInput = document.querySelector(
                'input[placeholder*="ID đơn hàng" i], input[placeholder*="Tìm kiếm" i]'
              );
              const orderLinks = document.querySelectorAll('a[href*="/order/detail"]');
              report.orderListSearchInput = { matched: Boolean(searchInput), count: searchInput ? 1 : 0 };
              report.orderListOrderLink = { matched: orderLinks.length > 0, count: orderLinks.length };
            }
            sendResponse({ ok: true, report });
            return true;
          }
          if (msg?.type === 'SCAN_NOW') {
            (async () => {
              for (let w = 0; w < 20 && isProcessing; w++) {
                await sleep(300);
              }
              sessionSkippedUnread.clear();
              await scanCycle(true);
              sendResponse({ ok: true });
            })();
            return true;
          }
          if (msg?.type === 'CREATE_ORDER_ACTIVE_STARRED') {
            (async () => {
              const conv = domAdapter.getActiveConversation();
              if (!conv) {
                sendResponse({ ok: false, error: 'Không tìm thấy hội thoại đang mở.' });
                return;
              }
              const res = await chrome.runtime.sendMessage({ type: 'CREATE_ORDER_FROM_STARRED', payload: conv });
              if (res?.ok && res.created) {
                showToast(`✅ Đã lên đơn đổi cho ${res.orderRow?.customerName || conv.customerName}`);
              } else if (res?.ok && res.duplicate) {
                showToast(`ℹ️ Đơn của ${conv.customerName} đã tồn tại (bỏ qua trùng).`);
              } else if (res?.skipped) {
                showToast(`⚠️ Bỏ qua ${conv.customerName}: ${res.reason}`);
              }
              sendResponse(res);
            })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
            return true;
          }
          if (msg?.type === 'BATCH_CREATE_STARRED_ORDERS') {
            (async () => {
              if (typeof domAdapter.getStarredConversations !== 'function') {
                sendResponse({ ok: false, error: 'Chỉ hỗ trợ trên TikTok Shop.' });
                return;
              }
              const starred = domAdapter.getStarredConversations();
              if (starred.length === 0) {
                sendResponse({
                  ok: false,
                  error: 'Không thấy hội thoại nào gắn sao trong danh sách (hãy lọc tab "Đã gắn sao" trên TikTok).',
                });
                return;
              }
              let created = 0;
              let duplicate = 0;
              let skipped = 0;
              const reasons = [];
              const limit = Math.min(starred.length, 30);
              for (let i = 0; i < limit; i++) {
                const item = starred[i];
                const prevSnap = domAdapter.getConversationSnapshot();
                item.element.click();
                await domAdapter.waitForConversationSwitch(prevSnap, 4000);
                // Wait up to 1.8s for right-hand order panel to finish loading
                let conv = domAdapter.getActiveConversation();
                for (let w = 0; w < 6; w++) {
                  if (conv?.orderContext) break;
                  await sleep(300);
                  conv = domAdapter.getActiveConversation();
                }
                if (!conv) {
                  skipped++;
                  if (reasons.length < 3) reasons.push(`${item.customerName}: Không đọc được hội thoại`);
                  continue;
                }
                const res = await chrome.runtime.sendMessage({ type: 'CREATE_ORDER_FROM_STARRED', payload: conv });
                if (res?.ok && res.created) created++;
                else if (res?.ok && res.duplicate) duplicate++;
                else {
                  skipped++;
                  const r = res?.reason || res?.error || 'Lỗi không xác định';
                  if (reasons.length < 3) reasons.push(`${conv.customerName}: ${r}`);
                }
                await sleep(300);
              }
              showToast(`⭐ Đã xử lý ${limit} hội thoại gắn sao: +${created} mới, ${duplicate} trùng, ${skipped} bỏ qua.`);
              sendResponse({ ok: true, total: limit, created, duplicate, skipped, reasons });
            })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
            return true;
          }

          if (msg?.type === 'TIKTOK_OPEN_CONVERSATION_BY_QUERY') {
            (async () => {
              if (typeof domAdapter.openConversationByQuery !== 'function') {
                sendResponse({ ok: false, error: 'Adapter chưa hỗ trợ tìm kiếm hội thoại.' });
                return;
              }
              const res = await domAdapter.openConversationByQuery(msg.payload?.query || '');
              sendResponse(res);
            })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
            return true;
          }
          if (msg?.type === 'TIKTOK_SEND_REVIEW_OUTREACH') {
            (async () => {
              const { replyText, mode = 'copilot', skipIfAlreadyMessaged = true } = msg.payload || {};
              if (!replyText || !String(replyText).trim()) {
                sendResponse({ ok: false, error: 'Thiếu nội dung tin nhắn.' });
                return;
              }
              let conv = null;
              for (let i = 0; i < 16; i++) {
                conv = domAdapter.getActiveConversation();
                if (conv && conv.conversationId) break;
                await sleep(500);
              }
              if (!conv) {
                sendResponse({ ok: false, error: 'Không đọc được khung chat khách hàng.' });
                return;
              }

              if (skipIfAlreadyMessaged && Array.isArray(conv.messages)) {
                const alreadySent = conv.messages.some(
                  (m) =>
                    m.sender === 'shop' &&
                    /(đánh giá\s*[12]\s*sao|chỗ nào chưa ưng|chưa hài lòng với sản phẩm|cập nhật lại đánh giá)/i.test(
                      m.text || ''
                    )
                );
                if (alreadySent) {
                  showToast(`ℹ️ ${conv.customerName} đã được nhắn hỗ trợ đánh giá trước đó — bỏ qua.`, false);
                  sendResponse({
                    ok: true,
                    skipped: true,
                    reason: 'already_messaged_review',
                    customerName: conv.customerName,
                    conversationId: conv.conversationId,
                  });
                  return;
                }
              }

              if (domAdapter.getChatInputValue().trim().length > 0) {
                showToast(`⏭️ Ô chat của ${conv.customerName} đang có nội dung nháp, không ghi đè.`, false);
                sendResponse({
                  ok: true,
                  skipped: true,
                  reason: 'draft_exists',
                  customerName: conv.customerName,
                  conversationId: conv.conversationId,
                });
                return;
              }

              let fillRes = domAdapter.fillChatInput(String(replyText).trim());
              for (let w = 0; w < 12 && !fillRes?.ok; w++) {
                await sleep(500);
                fillRes = domAdapter.fillChatInput(String(replyText).trim());
              }
              if (!fillRes?.ok) {
                const bodyTxt = document.body?.innerText || '';
                const hint = /không thể gửi tin nhắn|quá hạn|đã đóng/i.test(bodyTxt)
                  ? 'TikTok không cho phép nhắn tin đơn này (quá hạn/đã đóng).'
                  : fillRes?.error || 'Không điền được vào ô chat.';
                sendResponse({ ok: false, error: hint });
                return;
              }

              if (mode === 'auto') {
                await sleep(400);
                const sendRes = domAdapter.clickSendButton();
                if (!sendRes?.ok) {
                  sendResponse({ ok: false, error: sendRes?.error || 'Không bấm được nút Gửi.' });
                  return;
                }
                showToast(`✅ Đã nhắn hỗ trợ đánh giá cho ${conv.customerName}`);
                sendResponse({
                  ok: true,
                  sent: true,
                  filled: true,
                  customerName: conv.customerName,
                  conversationId: conv.conversationId,
                });
                return;
              }

              showToast(`💡 Đã điền tin nhắn hỗ trợ đánh giá cho ${conv.customerName}. Kiểm tra và bấm Gửi!`);
              sendResponse({
                ok: true,
                sent: false,
                filled: true,
                customerName: conv.customerName,
                conversationId: conv.conversationId,
              });
            })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
            return true;
          }
          if (msg?.type === 'TIKTOK_CHECK_REVIEW_REPLY') {
            (async () => {
              let conv = null;
              for (let i = 0; i < 16; i++) {
                conv = domAdapter.getActiveConversation();
                if (conv && conv.conversationId) break;
                await sleep(500);
              }
              if (!conv) {
                sendResponse({ ok: false, error: 'Không đọc được khung chat khách hàng.' });
                return;
              }
              const msgs = Array.isArray(conv.messages) ? conv.messages : [];
              let outreachIdx = -1;
              for (let i = msgs.length - 1; i >= 0; i--) {
                if (
                  msgs[i]?.sender === 'shop' &&
                  /(đánh giá|chỗ nào chưa ưng|chưa hài lòng|cập nhật lại đánh giá|cân nhắc cập nhật)/i.test(
                    msgs[i].text || ''
                  )
                ) {
                  outreachIdx = i;
                  break;
                }
              }
              const customerMsgsAfter =
                outreachIdx >= 0
                  ? msgs.slice(outreachIdx + 1).filter((m) => m?.sender === 'customer')
                  : [];
              const customerReplied =
                customerMsgsAfter.length > 0 || (outreachIdx === -1 && Boolean(conv.lastSenderIsCustomer));
              const lastReplyText =
                customerMsgsAfter.map((m) => m.text || (m.hasMedia ? '[Hình ảnh]' : '')).filter(Boolean).join(' · ') ||
                (customerReplied ? conv.lastCustomerMessage || '[Hình ảnh]' : '');

              sendResponse({
                ok: true,
                customerReplied,
                lastCustomerReply: lastReplyText,
                customerName: conv.customerName,
                conversationId: conv.conversationId,
              });
            })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
            return true;
          }
        } catch (err) {
          if (isContextInvalidatedError(err)) handleInvalidatedContext();
        }
        return false;
      });
    } catch (err) {
      if (isContextInvalidatedError(err)) {
        handleInvalidatedContext();
      } else {
        console.warn('[AutoTik] init error:', err);
      }
    }
  }

  init();
})();
