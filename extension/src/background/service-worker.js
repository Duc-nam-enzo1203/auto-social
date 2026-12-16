import {
  getSettings,
  getRules,
  getAllKbChunks,
  getHandoffs,
  getProcessedHashes,
  markMessageProcessed,
  appendLog,
  upsertHandoff,
  getLogs,
  getLearnedExamples,
  saveLearnedExamples,
  recordCopilotFeedback,
  getSyncedProducts,
} from '../shared/storage.js';
import { computeMessageHash } from '../shared/rules-engine.js';
import {
  extractExchangeFromConversation,
  pickMatchingOrderItemSpecs,
  runConversationPipeline,
} from '../shared/pipeline.js';
import { extractStylePairs, mergeLearnedExamples } from '../shared/style-learner.js';
import {
  extractExchangeWithGemini,
  generateGeminiReply,
  testGeminiConnection,
  verifyTagPhotoWithGemini,
} from '../shared/gemini-client.js';
import { appendOrderToSheet } from '../shared/sheet-client.js';
import {
  listPendingReviews,
  listMessagedReviews,
  markReviewResultOnSheet,
  buildReviewOutreachMessage,
  isOver24Hours,
  uploadReviewScreenshotOnSheet,
} from '../shared/review-client.js';
import { enforceChannelPolicy } from '../shared/policy-guard.js';
import { syncOrderToBackend, searchBackendProducts, syncReplyLogToBackend } from '../shared/backend-client.js';
import { queryJtOrder } from './jt-bridge.js';
import {
  fetchTikTokDeliveredDate,
  fetchTikTokOrderDetail,
  openCustomerChatFromOrderDetail,
} from './tiktok-order-bridge.js';

chrome.runtime.onInstalled.addListener(async () => {
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => { });
  }
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await refreshBadge();
});

async function refreshBadge() {
  try {
    const handoffs = await getHandoffs();
    const count = handoffs.length;
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    if (count > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#FE2C55' });
    }
  } catch {
    // Ignore badge errors in restricted contexts
  }
}

async function learnFromConversationMessages(messages = []) {
  if (!Array.isArray(messages) || messages.length < 2) return;
  const settings = await getSettings();
  if (settings.learnUserStyle === false) return;

  const logs = await getLogs();
  const botReplies = new Set(logs.map((l) => (l.replyText || '').trim()).filter(Boolean));
  const pairs = extractStylePairs(messages, botReplies);
  if (pairs.length === 0) return;

  const existing = await getLearnedExamples();
  const merged = mergeLearnedExamples(existing, pairs, 60);
  if (merged.length !== existing.length || pairs.some((p, idx) => merged[idx]?.shop === p.shop)) {
    await saveLearnedExamples(merged);
  }
}

async function dispatchOrderTarget(settings, orderRow) {
  const mode = settings.orderSyncTarget || 'sheet_first';
  if (mode === 'sheet_first') {
    if (!settings.googleSheetUrl) {
      return {
        ok: false,
        error: 'Chưa nhập Google Apps Script Web App URL trong Cài đặt để lên đơn Sheet trước.',
      };
    }
    return await appendOrderToSheet(settings.googleSheetUrl, orderRow);
  }
  if (settings.backendUrl) {
    return await syncOrderToBackend(settings.backendUrl, settings.backendApiKey, orderRow);
  }
  if (settings.googleSheetUrl) {
    return await appendOrderToSheet(settings.googleSheetUrl, orderRow);
  }
  return null;
}

async function handleProcessConversation(payload) {
  const {
    conversationId,
    customerName = 'Khách hàng',
    messages = [],
    lastCustomerMessage = '',
    hasMediaOnly = false,
    isUnreplied = false,
    force = false,
  } = payload || {};

  if (!conversationId) {
    return { action: 'skip', reason: 'missing_conversation_id' };
  }

  const settings = await getSettings();
  if (!settings.enabled) {
    return { action: 'skip', reason: 'disabled' };
  }

  await learnFromConversationMessages(messages).catch(() => { });

  if (!force && settings.onlyReplyUnreplied !== false && !isUnreplied) {
    return { action: 'skip', reason: 'not_unreplied' };
  }

  const messageHash = computeMessageHash(
    `${conversationId}::${messages.length}::${lastCustomerMessage || (hasMediaOnly ? '[MEDIA_ONLY]' : '')}`
  );

  const processed = await getProcessedHashes();
  if (!force && processed[conversationId]?.hash === messageHash) {
    return { action: 'skip', reason: 'already_processed' };
  }

  // Track if customer is clarifying/re-asking right after a bot reply
  if (
    /^(không|k\b|ko\b|ý mình|ý em|nhầm|không phải|k phải)/i.test((lastCustomerMessage || '').trim()) ||
    /(chứ không phải|chứ k phải|chứ ko phải)/i.test(lastCustomerMessage || '')
  ) {
    await recordCopilotFeedback('reasked').catch(() => { });
  }

  const [rules, kbChunks, learnedExamples, syncedProducts] = await Promise.all([
    getRules(),
    getAllKbChunks(),
    settings.learnUserStyle !== false ? getLearnedExamples() : Promise.resolve([]),
    getSyncedProducts(),
  ]);

  let enrichedPayload = payload;
  if (settings.backendUrl) {
    const products = await searchBackendProducts(settings.backendUrl, settings.backendApiKey).catch(() => []);
    if (products.length > 0) {
      const catalogText = products
        .slice(0, 15)
        .map((p) => `${p.name} (${p.sku}) | Màu: ${p.colors} | Size: ${p.sizes} | Tồn: ${p.stock} | Giá: ${p.price}đ`)
        .join('\n');
      enrichedPayload = {
        ...payload,
        productContext: [payload.productContext, `=== KHO SẢN PHẨM BACKEND ===\n${catalogText}`]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
  }

  const hasOrderSink = Boolean(settings.backendUrl || settings.googleSheetUrl);
  const syncOrderToBoth = hasOrderSink
    ? async (row) => {
      let enrichedRow = { ...row };
      if (
        enrichedRow.channel === 'TikTok' &&
        enrichedRow.platformOrderId &&
        (!enrichedRow.phone || !enrichedRow.address)
      ) {
        const detail = await fetchTikTokOrderDetail(enrichedRow.platformOrderId).catch(() => null);
        if (detail) {
          let finalItemSpec = enrichedRow.itemSpec;
          if (detail.itemSpec) {
            if (enrichedRow.targetSize) {
              const targetSz = enrichedRow.targetSize.toUpperCase();
              const sizeTailRe = /(?<=\s|-)((?:2XL|XXL|XL|XS|S|M|L))(?=\s*$)/i;
              const tailMatch = detail.itemSpec.match(sizeTailRe);
              if (tailMatch) {
                finalItemSpec = detail.itemSpec.replace(sizeTailRe, targetSz);
              } else {
                finalItemSpec = `${detail.itemSpec} - ${targetSz}`;
              }
            } else {
              finalItemSpec = detail.itemSpec;
            }
          }
          const cleanDetailName =
            detail.customerName && !/\*{3,}/.test(detail.customerName) ? detail.customerName : '';
          enrichedRow = {
            ...enrichedRow,
            customerName: cleanDetailName || enrichedRow.customerName,
            phone: detail.phone || enrichedRow.phone,
            address: detail.address || enrichedRow.address,
            itemSpec: finalItemSpec,
          };
        }
      }

      if (
        enrichedRow.channel === 'TikTok' &&
        !enrichedRow.platformOrderId &&
        !enrichedRow.phone &&
        !enrichedRow.address
      ) {
        return { ok: false, skipped: true, reason: 'missing_order_info' };
      }

      return await dispatchOrderTarget(settings, enrichedRow);
    }
    : null;

  const channel = payload?.channel || (String(conversationId).startsWith('meta_') ? 'meta' : 'tiktok');
  const channelExtraPrompt = channel === 'meta' ? settings.metaPrompt : settings.tiktokPrompt;
  const effectiveSettings = channelExtraPrompt
    ? {
      ...settings,
      shopPrompt: [settings.shopPrompt, channelExtraPrompt].filter(Boolean).join('\n\n'),
    }
    : settings;

  const result = await runConversationPipeline({
    payload: enrichedPayload,
    settings: effectiveSettings,
    rules,
    kbChunks,
    learnedExamples,
    syncedProducts,
    messageHash,
    generateAiReply: generateGeminiReply,
    verifyTagPhoto: verifyTagPhotoWithGemini,
    lookupJtOrder: (q) => queryJtOrder({ ...q, cacheMinutes: settings.jtCacheMinutes ?? 5 }),
    lookupOrderDeliveredDate: (orderId) => fetchTikTokDeliveredDate(orderId),
    syncOrderToSheet: syncOrderToBoth,
  });

  if (result.action === 'reply' && Array.isArray(result.imageUrlsToAttach) && result.imageUrlsToAttach.length > 0) {
    const attachments = [];
    for (let i = 0; i < Math.min(3, result.imageUrlsToAttach.length); i++) {
      const imgUrl = result.imageUrlsToAttach[i];
      try {
        const res = await fetch(imgUrl, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) continue;
        const mimeType = res.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
        const buf = new Uint8Array(await res.arrayBuffer());
        let binary = '';
        for (let j = 0; j < buf.length; j += 0x8000) {
          binary += String.fromCharCode(...buf.subarray(j, j + 0x8000));
        }
        const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
        attachments.push({
          dataUrl: `data:${mimeType};base64,${btoa(binary)}`,
          mimeType,
          fileName: `product-${i + 1}.${ext}`,
        });
      } catch {
        // Skip failed image fetch safely
      }
    }
    if (attachments.length > 0) {
      result.attachments = attachments;
    }
  }

  if (result.action === 'handoff') {
    await upsertHandoff({
      channel,
      conversationId,
      customerName,
      lastMessage: lastCustomerMessage || '[Hình ảnh / Media]',
      reason: result.reason,
    });
    await markMessageProcessed(conversationId, messageHash);
    const handoffLog = {
      type: 'handoff',
      channel,
      conversationId,
      customerName,
      customerMessage: lastCustomerMessage || '[Hình ảnh / Media]',
      reason: result.reason,
    };
    await appendLog(handoffLog, settings.maxLogs);
    if (settings.backendUrl) {
      syncReplyLogToBackend(settings.backendUrl, settings.backendApiKey, handoffLog).catch(() => { });
    }
    await refreshBadge();
  } else if (result.action === 'skip' && result.detail) {
    await appendLog(
      {
        type: 'skipped',
        channel,
        conversationId,
        customerName,
        customerMessage: lastCustomerMessage,
        reason: result.detail,
      },
      settings.maxLogs
    );
  } else if (result.action === 'error') {
    await appendLog(
      {
        type: 'error',
        channel,
        conversationId,
        customerName,
        customerMessage: lastCustomerMessage,
        reason: result.error || 'Lỗi gọi Gemini API',
      },
      settings.maxLogs
    );
  }

  return result;
}

let reviewBatchCancelled = false;

function sleepSw(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processSingleReviewOutreach(review, settings, options = {}) {
  const mode = options.mode || 'copilot';
  const skipIfAlreadyMessaged = options.skipIfAlreadyMessaged !== false;
  const updateSheet = Boolean(options.updateSheet);

  let rawReply = buildReviewOutreachMessage(review, settings.shopName);
  // TikTok Policy (Part III item 5): never promise money, gifts, or vouchers in exchange for updating a review
  if (
    /(voucher|mã giảm|tặng quà|gửi quà|tặng tiền|chuyển khoản|hoàn tiền|lì xì)/i.test(rawReply) &&
    /(đánh giá|\bsao\b|sửa|cập nhật|đổi lại)/i.test(rawReply)
  ) {
    rawReply = buildReviewOutreachMessage({ ...review, suggestedMessage: '' }, settings.shopName);
  }
  const guarded = enforceChannelPolicy(rawReply, 'tiktok');
  const replyText = guarded.replyText || rawReply;

  const navRes = await openCustomerChatFromOrderDetail(review.orderId);
  if (!navRes?.ok || !navRes.chatTabId) {
    return {
      ok: false,
      orderId: review.orderId,
      error: navRes?.error || 'Không mở được tab chat từ chi tiết đơn.',
    };
  }

  let sendRes = null;
  try {
    sendRes = await chrome.tabs.sendMessage(navRes.chatTabId, {
      type: 'TIKTOK_SEND_REVIEW_OUTREACH',
      payload: { replyText, mode, skipIfAlreadyMessaged },
    });
  } catch (err) {
    if (chrome.scripting?.executeScript) {
      await chrome.scripting
        .executeScript({
          target: { tabId: navRes.chatTabId },
          files: ['src/content/selectors.js', 'src/content/channels/tiktok-adapter.js', 'src/content/content.js'],
        })
        .catch(() => { });
      await sleepSw(500);
      sendRes = await chrome.tabs
        .sendMessage(navRes.chatTabId, {
          type: 'TIKTOK_SEND_REVIEW_OUTREACH',
          payload: { replyText, mode, skipIfAlreadyMessaged },
        })
        .catch(() => null);
    }
    if (!sendRes) {
      return {
        ok: false,
        orderId: review.orderId,
        error: `Không gửi được lệnh tới tab Chat: ${err?.message || err}`,
      };
    }
  }

  if (!sendRes?.ok) {
    return {
      ok: false,
      orderId: review.orderId,
      error: sendRes?.error || 'Lỗi khi thao tác trên khung chat.',
    };
  }

  let sheetUpdated = false;
  if (updateSheet && settings.reviewSheetUrl && (sendRes.sent || sendRes.reason === 'already_messaged_review')) {
    const markRes = await markReviewResultOnSheet(settings.reviewSheetUrl, {
      orderId: review.orderId,
      rowNumber: review.rowNumber,
      result: sendRes.sent ? 'Đã nhắn khách' : 'Đã trả lời',
    });
    sheetUpdated = Boolean(markRes?.ok);
  }

  if (sendRes.sent) {
    await appendLog(
      {
        channel: 'tiktok',
        type: 'review_outreach',
        conversationId: sendRes.conversationId || `review_${review.orderId}`,
        customerName: sendRes.customerName || navRes.orderInfo?.customerName || 'Khách hàng',
        customerMessage: `[Đánh giá ${review.stars || '?'}★] #${review.orderId}`,
        replyText,
        source: 'Sheet Đánh giá (Trang 3)',
      },
      settings.maxLogs
    );
  }

  return {
    ok: true,
    orderId: review.orderId,
    customerName: sendRes.customerName || navRes.orderInfo?.customerName || '',
    sent: Boolean(sendRes.sent),
    filled: Boolean(sendRes.filled),
    skipped: Boolean(sendRes.skipped),
    reason: sendRes.reason || '',
    sheetUpdated,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'OPEN_SIDEPANEL': {
          if (chrome.sidePanel?.open && sender.tab?.windowId) {
            await chrome.sidePanel.open({ windowId: sender.tab.windowId });
          }
          sendResponse({ ok: true });
          break;
        }
        case 'PROCESS_CONVERSATION': {
          const result = await handleProcessConversation(message.payload);
          sendResponse(result);
          break;
        }
        case 'TEST_GEMINI': {
          try {
            const res = await testGeminiConnection(message.payload?.apiKey, message.payload?.model);
            sendResponse({
              ok: true,
              model: res.model,
              availableModels: res.availableModels || [],
            });
          } catch (err) {
            sendResponse({ ok: false, error: err.message });
          }
          break;
        }
        case 'LOG_EVENT': {
          const settings = await getSettings();
          await appendLog(message.payload || {}, settings.maxLogs);
          sendResponse({ ok: true });
          break;
        }
        case 'REFRESH_BADGE': {
          await refreshBadge();
          sendResponse({ ok: true });
          break;
        }
        case 'LEARN_STYLE': {
          await learnFromConversationMessages(message.payload?.messages || []);
          sendResponse({ ok: true });
          break;
        }
        case 'CONFIRM_REPLY_SENT': {
          const { conversationId, messageHash, logEntry } = message.payload || {};
          if (conversationId && messageHash) {
            await markMessageProcessed(conversationId, messageHash);
          }
          if (logEntry) {
            const settings = await getSettings();
            await appendLog(logEntry, settings.maxLogs);
            if (settings.backendUrl) {
              syncReplyLogToBackend(settings.backendUrl, settings.backendApiKey, logEntry).catch(() => { });
            }
          }
          sendResponse({ ok: true });
          break;
        }
        case 'COPILOT_FEEDBACK': {
          const { kind, customerText, editedText } = message.payload || {};
          await recordCopilotFeedback(kind);
          if (kind === 'edited' && customerText && editedText) {
            const existing = await getLearnedExamples();
            const merged = mergeLearnedExamples(
              existing,
              [{ customer: customerText, shop: editedText }],
              60
            );
            await saveLearnedExamples(merged);
          }
          sendResponse({ ok: true });
          break;
        }
        case 'CREATE_ORDER_FROM_STARRED': {
          const conv = message.payload || {};
          const settings = await getSettings();
          if (!settings.backendUrl && !settings.googleSheetUrl) {
            sendResponse({ ok: false, error: 'Chưa cấu hình Backend URL hoặc Google Apps Script URL trong Settings.' });
            break;
          }
          let orderRow = extractExchangeFromConversation(conv);
          if (settings.useGeminiFallback !== false && settings.geminiApiKey) {
            const aiExtract = await extractExchangeWithGemini({
              apiKey: settings.geminiApiKey,
              model: settings.geminiModel,
              conversation: {
                customerName: conv.customerName,
                messages: conv.messages,
                orderContext: conv.orderContext,
              },
            }).catch(() => null);
            if (aiExtract) {
              orderRow = {
                ...orderRow,
                platformOrderId: aiExtract.platformOrderId || orderRow.platformOrderId,
                targetSize: aiExtract.targetSize || orderRow.targetSize,
                targetColor: aiExtract.targetColor || '',
                targetItemHint: aiExtract.targetItemHint || '',
                exchangeType: aiExtract.exchangeType || orderRow.exchangeType,
                note: aiExtract.note || orderRow.note,
              };
            }
          }
          if (orderRow.platformOrderId && (!orderRow.phone || !orderRow.address)) {
            const detail = await fetchTikTokOrderDetail(orderRow.platformOrderId).catch(() => null);
            if (detail) {
              const chatHint = [
                orderRow.targetItemHint,
                orderRow.targetColor,
                orderRow.note,
                ...(Array.isArray(conv.messages)
                  ? conv.messages.filter((m) => m?.sender === 'customer').slice(-6).map((m) => m.text || '')
                  : []),
              ]
                .filter(Boolean)
                .join(' ');
              const matchedSpecs = pickMatchingOrderItemSpecs(detail, chatHint);
              let finalItemSpec = orderRow.itemSpec;
              if (matchedSpecs.length > 0) {
                const updatedSpecs = matchedSpecs.map((spec) => {
                  if (!orderRow.targetSize) return spec;
                  const targetSz = orderRow.targetSize.toUpperCase();
                  const sizeTailRe = /(?<=\s|-)((?:2XL|XXL|XL|XS|S|M|L))(?=\s*$)/i;
                  const tailMatch = spec.match(sizeTailRe);
                  return tailMatch ? spec.replace(sizeTailRe, targetSz) : `${spec} - ${targetSz}`;
                });
                finalItemSpec = updatedSpecs.join(' , ');
                if (orderRow.targetColor) {
                  finalItemSpec = `${finalItemSpec} | Đổi màu: ${orderRow.targetColor}`;
                }
              }
              const cleanDetailName =
                detail.customerName && !/\*{3,}/.test(detail.customerName) ? detail.customerName : '';
              orderRow = {
                ...orderRow,
                customerName: cleanDetailName || orderRow.customerName,
                phone: detail.phone || orderRow.phone,
                address: detail.address || orderRow.address,
                itemSpec: finalItemSpec,
              };
            }
          }

          if (!orderRow.platformOrderId && !orderRow.phone && !orderRow.address) {
            sendResponse({ ok: false, skipped: true, reason: 'Thiếu mã đơn hàng / SĐT / địa chỉ.' });
            break;
          }

          const res = await dispatchOrderTarget(settings, orderRow);
          sendResponse({ ...res, orderRow });
          break;
        }
        case 'TEST_CHAT_PIPELINE': {
          const p = message.payload || {};
          const settings = await getSettings();
          const channel = p.channel === 'meta' ? 'meta' : 'tiktok';
          const channelExtraPrompt = channel === 'meta' ? settings.metaPrompt : settings.tiktokPrompt;
          const effectiveSettings = channelExtraPrompt
            ? {
              ...settings,
              shopPrompt: [settings.shopPrompt, channelExtraPrompt].filter(Boolean).join('\n\n'),
            }
            : settings;

          const [rules, kbChunks, learnedExamples, syncedProducts] = await Promise.all([
            getRules(),
            getAllKbChunks(),
            settings.learnUserStyle !== false ? getLearnedExamples() : Promise.resolve([]),
            getSyncedProducts(),
          ]);

          let productContext = String(p.productContext || '').trim();
          if (settings.productContext) {
            productContext = [productContext, settings.productContext].filter(Boolean).join('\n\n');
          }

          const res = await runConversationPipeline({
            payload: {
              channel,
              conversationId: `test_${channel}`,
              customerName: 'Khách Test',
              messages: Array.isArray(p.messages) ? p.messages : [],
              lastCustomerMessage: String(p.lastCustomerMessage || ''),
              productContext,
              orderContext: String(p.orderContext || ''),
            },
            settings: effectiveSettings,
            rules,
            kbChunks,
            learnedExamples,
            syncedProducts,
            messageHash: `test_${Date.now()}`,
            generateAiReply: generateGeminiReply,
            verifyTagPhoto: verifyTagPhotoWithGemini,
            lookupJtOrder: null,
            syncOrderToSheet: null, // Dry-run: never create real orders when testing AI
          });
          sendResponse({ ok: true, result: res });
          break;
        }
        case 'FETCH_PENDING_REVIEWS': {
          const settings = await getSettings();
          const url = String(message.payload?.url || settings.reviewSheetUrl || '').trim();
          const includeDone = Boolean(message.payload?.includeDone);
          const res = await listPendingReviews(url, { includeDone });
          sendResponse(res);
          break;
        }
        case 'PROCESS_REVIEW_ORDER': {
          const settings = await getSettings();
          const p = message.payload || {};
          const review = p.review || { orderId: p.orderId };
          const res = await processSingleReviewOutreach(review, settings, {
            mode: p.mode || 'copilot',
            skipIfAlreadyMessaged: p.skipIfAlreadyMessaged !== false,
            updateSheet: Boolean(p.updateSheet),
          });
          sendResponse(res);
          break;
        }
        case 'STOP_BATCH_REVIEWS': {
          reviewBatchCancelled = true;
          sendResponse({ ok: true });
          break;
        }
        case 'BATCH_PROCESS_REVIEWS': {
          const settings = await getSettings();
          const p = message.payload || {};
          const reviews = Array.isArray(p.reviews) ? p.reviews : [];
          if (reviews.length === 0) {
            sendResponse({ ok: false, error: 'Không có đơn đánh giá nào để xử lý.' });
            break;
          }
          const mode = p.mode || 'copilot';
          const updateSheet = mode === 'auto' && p.updateSheet !== false;
          reviewBatchCancelled = false;

          let sent = 0;
          let filled = 0;
          let skipped = 0;
          let failed = 0;
          const results = [];

          for (let i = 0; i < reviews.length; i++) {
            if (reviewBatchCancelled) break;
            const r = reviews[i];
            chrome.runtime
              .sendMessage({
                type: 'REVIEW_BATCH_PROGRESS',
                payload: { current: i + 1, total: reviews.length, orderId: r.orderId },
              })
              .catch(() => { });

            const itemRes = await processSingleReviewOutreach(r, settings, {
              mode,
              skipIfAlreadyMessaged: p.skipIfAlreadyMessaged !== false,
              updateSheet,
            });
            results.push(itemRes);
            if (!itemRes.ok) {
              failed++;
              await appendLog(
                {
                  channel: 'tiktok',
                  type: 'review_outreach_error',
                  conversationId: `review_${r.orderId}`,
                  customerName: `Đơn #${r.orderId}`,
                  customerMessage: `[Đánh giá ${r.stars || '?'}★]`,
                  replyText: itemRes.error || 'Lỗi không xác định',
                  source: 'Lỗi CSKH 1–2 sao',
                },
                settings.maxLogs
              ).catch(() => { });
            } else if (itemRes.skipped) skipped++;
            else if (itemRes.sent) sent++;
            else if (itemRes.filled) filled++;

            if (i < reviews.length - 1 && !reviewBatchCancelled) {
              const delay = Math.floor(Math.random() * 2500) + 3000;
              await sleepSw(delay);
            }
          }

          sendResponse({
            ok: true,
            cancelled: reviewBatchCancelled,
            total: reviews.length,
            sent,
            filled,
            skipped,
            failed,
            results,
          });
          break;
        }
        case 'CHECK_REVIEW_REPLIES': {
          const settings = await getSettings();
          if (!settings.reviewSheetUrl) {
            sendResponse({ ok: false, error: 'Chưa cấu hình URL Sheet Đánh giá.' });
            break;
          }
          const listRes = await listMessagedReviews(settings.reviewSheetUrl);
          if (!listRes.ok) {
            sendResponse({ ok: false, error: listRes.error || 'Không đọc được Sheet Đánh giá.' });
            break;
          }
          const rows = (listRes.reviews || []).slice(0, 20);
          const repliedList = [];
          let markedNoReply = 0;
          let waiting = 0;
          let failed = 0;

          reviewBatchCancelled = false;
          for (const review of rows) {
            if (reviewBatchCancelled) break;
            const navRes = await openCustomerChatFromOrderDetail(review.orderId);
            if (!navRes?.ok || !navRes.chatTabId) {
              failed++;
              continue;
            }
            let checkRes = await chrome.tabs
              .sendMessage(navRes.chatTabId, { type: 'TIKTOK_CHECK_REVIEW_REPLY' })
              .catch(() => null);
            if (!checkRes && chrome.scripting?.executeScript) {
              await chrome.scripting
                .executeScript({
                  target: { tabId: navRes.chatTabId },
                  files: ['src/content/selectors.js', 'src/content/channels/tiktok-adapter.js', 'src/content/content.js'],
                })
                .catch(() => { });
              await sleepSw(500);
              checkRes = await chrome.tabs
                .sendMessage(navRes.chatTabId, { type: 'TIKTOK_CHECK_REVIEW_REPLY' })
                .catch(() => null);
            }
            if (!checkRes?.ok) {
              failed++;
              continue;
            }
            if (checkRes.customerReplied) {
              repliedList.push({
                orderId: review.orderId,
                customerName: checkRes.customerName || navRes.orderInfo?.customerName || 'Khách hàng',
                lastCustomerReply: checkRes.lastCustomerReply || '',
                stars: review.stars || 0,
              });
            } else if (isOver24Hours(review.processedDate)) {
              const markRes = await markReviewResultOnSheet(settings.reviewSheetUrl, {
                orderId: review.orderId,
                rowNumber: review.rowNumber,
                result: 'Khách không phản hồi',
              });
              if (markRes?.ok) markedNoReply++;
              else failed++;
            } else {
              waiting++;
            }
            await sleepSw(1200);
          }

          await chrome.storage.local.set({ reviewRepliesAlert: repliedList }).catch(() => { });
          sendResponse({
            ok: true,
            totalChecked: rows.length,
            repliedList,
            markedNoReply,
            waiting,
            failed,
          });
          break;
        }
        case 'CAPTURE_REVIEW_SCREENSHOTS': {
          const settings = await getSettings();
          const p = message.payload || {};
          const targetOrderIds = Array.isArray(p.targetOrderIds) ? p.targetOrderIds : [];
          const maxStars = Number(p.maxStars) || 2;

          const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
          const activeTab = tabs[0];
          if (!activeTab?.id || !/seller(?:-vn)?\.tiktok\.com\/product\/rating/i.test(activeTab.url || '')) {
            sendResponse({
              ok: false,
              error: 'Hãy mở trang Quản lý đánh giá TikTok (seller-vn.tiktok.com/product/rating) rồi bấm Chụp ảnh.',
            });
            break;
          }

          let listRes = await chrome.tabs
            .sendMessage(activeTab.id, {
              type: 'TIKTOK_LIST_RATING_ROWS',
              payload: { targetOrderIds, maxStars },
            })
            .catch(() => null);

          if (!listRes && chrome.scripting?.executeScript) {
            await chrome.scripting
              .executeScript({
                target: { tabId: activeTab.id },
                files: ['src/content/channels/tiktok-rating-adapter.js'],
              })
              .catch(() => { });
            await sleepSw(300);
            listRes = await chrome.tabs
              .sendMessage(activeTab.id, {
                type: 'TIKTOK_LIST_RATING_ROWS',
                payload: { targetOrderIds, maxStars },
              })
              .catch(() => null);
          }

          let rows = Array.isArray(listRes?.rows) ? listRes.rows : [];
          if (targetOrderIds.length > 0) {
            rows = targetOrderIds.slice(0, 150).map((id) => ({
              orderId: String(id).replace(/^#/, '').trim(),
              stars: 0,
            }));
          }
          if (rows.length === 0) {
            sendResponse({
              ok: false,
              error: 'Không tìm thấy dòng đánh giá 1–2 sao nào đang hiển thị trên trang.',
            });
            break;
          }

          let downloaded = 0;
          let sheetUpdated = 0;
          let failed = 0;
          const details = [];

          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            chrome.runtime
              .sendMessage({
                type: 'REVIEW_CAPTURE_PROGRESS',
                payload: { current: i + 1, total: rows.length, orderId: row.orderId },
              })
              .catch(() => { });

            const scrollRes = await chrome.tabs
              .sendMessage(activeTab.id, {
                type: 'TIKTOK_SCROLL_TO_RATING_ROW',
                payload: { orderId: row.orderId, useSearch: targetOrderIds.length > 0 },
              })
              .catch(() => null);

            if (!scrollRes?.ok || !scrollRes.rect) {
              failed++;
              details.push({ ok: false, orderId: row.orderId, error: scrollRes?.error || 'Không cuộn tới dòng.' });
              continue;
            }
            const resolvedStars = scrollRes.stars || row.stars || 0;

            try {
              const fullDataUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId, { format: 'png' });
              const dpr = Number(scrollRes.dpr) || 1;
              const { x, y, width, height } = scrollRes.rect;

              const resp = await fetch(fullDataUrl);
              const fullBlob = await resp.blob();
              const bitmap = await createImageBitmap(fullBlob);

              const sx = Math.max(0, Math.round(x * dpr));
              const sy = Math.max(0, Math.round(y * dpr));
              const sw = Math.min(bitmap.width - sx, Math.max(1, Math.round(width * dpr)));
              const sh = Math.min(bitmap.height - sy, Math.max(1, Math.round(height * dpr)));

              const canvas = new OffscreenCanvas(sw, sh);
              const ctx = canvas.getContext('2d');
              ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
              bitmap.close();

              const croppedBlob = await canvas.convertToBlob({ type: 'image/png' });
              const buf = await croppedBlob.arrayBuffer();
              const bytes = new Uint8Array(buf);
              let binary = '';
              const chunkSize = 0x8000;
              for (let c = 0; c < bytes.length; c += chunkSize) {
                binary += String.fromCharCode(...bytes.subarray(c, c + chunkSize));
              }
              const base64 = btoa(binary);
              const croppedDataUrl = `data:image/png;base64,${base64}`;
              const starTag = resolvedStars ? `${resolvedStars}sao` : 'danhgia';
              const fileName = `${row.orderId}_${starTag}.png`;

              if (chrome.downloads?.download) {
                await chrome.downloads
                  .download({
                    url: croppedDataUrl,
                    filename: `AutoSocial-DanhGia/${fileName}`,
                    saveAs: false,
                    conflictAction: 'uniquify',
                  })
                  .then(() => {
                    downloaded++;
                  })
                  .catch(() => { });
              }

              let noteAdded = false;
              if (settings.reviewSheetUrl) {
                const upRes = await uploadReviewScreenshotOnSheet(settings.reviewSheetUrl, {
                  orderId: row.orderId,
                  fileName,
                  imageBase64: base64,
                  stars: resolvedStars,
                });
                if (upRes?.ok) {
                  sheetUpdated++;
                  noteAdded = true;
                }
              }

              details.push({ ok: true, orderId: row.orderId, fileName, noteAdded });
            } catch (err) {
              failed++;
              const errMsg = String(err?.message || err);
              details.push({ ok: false, orderId: row.orderId, error: errMsg });
              await appendLog(
                {
                  channel: 'tiktok',
                  type: 'review_capture_error',
                  conversationId: `review_${row.orderId}`,
                  customerName: `Đơn #${row.orderId}`,
                  customerMessage: '[Chụp ảnh đánh giá]',
                  replyText: errMsg,
                  source: 'Lỗi chụp ảnh đánh giá',
                },
                settings.maxLogs
              ).catch(() => { });
            }

            await sleepSw(650);
          }

          sendResponse({
            ok: true,
            total: rows.length,
            downloaded,
            sheetUpdated,
            failed,
            details,
          });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      try {
        sendResponse({ ok: false, action: 'error', error: err?.message || 'Service worker error' });
      } catch {
        // Channel already closed
      }
    }
  })();

  return true;
});
