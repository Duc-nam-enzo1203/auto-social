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
import { extractExchangeFromConversation, runConversationPipeline } from '../shared/pipeline.js';
import { extractStylePairs, mergeLearnedExamples } from '../shared/style-learner.js';
import { generateGeminiReply, testGeminiConnection, verifyTagPhotoWithGemini } from '../shared/gemini-client.js';
import { appendOrderToSheet } from '../shared/sheet-client.js';
import { syncOrderToBackend, searchBackendProducts, syncReplyLogToBackend } from '../shared/backend-client.js';
import { queryJtOrder } from './jt-bridge.js';
import { fetchTikTokOrderDetail } from './tiktok-order-bridge.js';

chrome.runtime.onInstalled.addListener(async () => {
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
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

  await learnFromConversationMessages(messages).catch(() => {});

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
    await recordCopilotFeedback('reasked').catch(() => {});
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
      syncReplyLogToBackend(settings.backendUrl, settings.backendApiKey, handoffLog).catch(() => {});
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
              syncReplyLogToBackend(settings.backendUrl, settings.backendApiKey, logEntry).catch(() => {});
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
          if (orderRow.platformOrderId && (!orderRow.phone || !orderRow.address)) {
            const detail = await fetchTikTokOrderDetail(orderRow.platformOrderId).catch(() => null);
            if (detail) {
              let finalItemSpec = orderRow.itemSpec;
              if (detail.itemSpec) {
                if (orderRow.targetSize) {
                  const targetSz = orderRow.targetSize.toUpperCase();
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
