/**
 * Shared Pure Decision Pipeline for AutoTik.
 * Used identically by both background/service-worker.js and tests/eval-harness.mjs
 * so test results always match production behavior.
 */

import { evaluateHandoff, matchRule } from './rules-engine.js';
import { searchKnowledgeBase } from './local-kb.js';
import { adviseSize } from './size-advisor.js';
import {
  adviseOrderStatus,
  daysSinceOrder,
  extractOrderDetails,
  hasActiveOrCompletedRefund,
  isDeliveryQuery,
  isExchangeOrderInChat,
  resolveTargetOrder,
} from './order-advisor.js';
import { adviseJtOrder } from './jt-advisor.js';
import { enforceChannelPolicy } from './policy-guard.js';

export function getConversationHistoryState(messages = []) {
  if (!Array.isArray(messages)) {
    return {
      alreadyConfirmedExchange: false,
      alreadyReceivedTagPhoto: false,
      alreadyAskedForTagPhoto: false,
    };
  }
  const prior = messages.slice(0, -1);
  return {
    alreadyConfirmedExchange: prior.some(
      (m) =>
        m.sender === 'shop' &&
        /(đổi size thành công|ghi nhận thông tin đơn đổi|đã ghi nhận đổi sang size|đã lên đơn đổi|lên đơn đổi cho|đã tạo đơn đổi|đổi sang size .* cho mình rồi)/i.test(
          m.text || ''
        )
    ),
    alreadyReceivedTagPhoto: prior.some(
      (m) =>
        (m.sender === 'shop' && /đã nhận được ảnh/i.test(m.text || '')) ||
        (m.sender === 'customer' && Boolean(m.hasMedia))
    ),
    alreadyAskedForTagPhoto: prior.some(
      (m) => m.sender === 'shop' && /(tem mác|nguyên tem)/i.test(m.text || '')
    ),
  };
}

export function evaluateExchangeFollowup(
  messages = [],
  lastCustomerMessage = '',
  hasMediaOnly = false,
  hasTrailingMedia = false,
  productContext = '',
  currentOrderSize = ''
) {
  if (!Array.isArray(messages) || messages.length < 2) return null;

  const normMsg = (lastCustomerMessage || '').toLowerCase().trim();
  const defectOrWrongItemRe =
    /(bị lỗi|hàng lỗi|sản phẩm lỗi|tay áo.*lỗi|lỗi.*(?:áo|quần|tay|cổ|in|may)|bị rách|rách rồi|bung chỉ|bị bẩn|ố vàng|gửi nhầm|nhầm mẫu|sai mẫu|sai màu|nhầm màu|sai size|sai sz|nhầm size|nhầm sz|(?:mua|đặt|chọn)\s*(?:size|sz)?\s*[a-z0-9]*\s*mà\s*(?:gửi|giao|nhận)|tróc)/i;
  if (
    /(chưa tới|chưa nhận|giao hàng|ship|hôm rồi|ngày rồi|lâu quá|bao lâu|bao giờ|khi nào|mấy ngày|hoàn|hủy|huỷ)/i.test(
      normMsg
    ) ||
    defectOrWrongItemRe.test(normMsg)
  ) {
    return null;
  }

  // Also bail out if recent customer messages in this conversation are about a defect / wrong color / wrong item
  // (e.g. "Sai màu shop ơi" -> shop: "cho xin ảnh" -> customer sends photo + order ID)
  const recentCustomerMsgs = messages
    .filter((m) => m?.sender === 'customer')
    .slice(-8)
    .map((m) => (m?.text || '').toLowerCase());
  const customerMentionedSizeExchange = recentCustomerMsgs.some((t) =>
    /(đổi\s*(?:size|sz|kích\s*cỡ)|mặc\s*(?:rộng|chật)|hơi\s*(?:rộng|chật|ngắn))/i.test(t)
  );
  if (!customerMentionedSizeExchange && recentCustomerMsgs.some((t) => defectOrWrongItemRe.test(t))) {
    return null;
  }

  const historyState = getConversationHistoryState(messages);
  const sizeMatch = normMsg.match(/(?<![\p{L}\p{N}])(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)(?![\p{L}\p{N}])/iu);
  const mentionsTargetSize = Boolean(sizeMatch);
  const isPureSizeAck = /^(?:dạ|vâng|ok|đổi(?:\s*sang)?)?\s*(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)(?:\s*(?:ạ|nha|nhé|nhá))*[.!?]*$/iu.test(
    normMsg
  );

  // If exchange was ALREADY confirmed earlier and customer just repeats/confirms size (e.g. "Sz s ạ")
  if (historyState.alreadyConfirmedExchange && isPureSizeAck && sizeMatch) {
    const chosenSize = sizeMatch[1].toUpperCase();
    return {
      source: 'Policy: Nhắc lại xác nhận đổi size',
      replyText: `Dạ vâng, shop đã ghi nhận đổi sang size ${chosenSize} cho mình rồi ạ! Mình vui lòng đợi đơn vị vận chuyển giao đổi nhận sản phẩm mới giúp shop nhé ạ.`,
    };
  }

  // Inspect up to the most recent 15 non-bot messages before the current customer turn
  let lastAskPhotoIdx = -1;
  let askedWhichSize = false;
  let seenRealMsgs = 0;

  for (let i = messages.length - 2; i >= 0 && seenRealMsgs < 15; i--) {
    const m = messages[i];
    if (m.sender === 'tiktok_bot') continue;
    seenRealMsgs++;
    if (m.sender !== 'shop') continue;
    const t = (m.text || '').toLowerCase();
    if (t.includes('đổi size thành công') || t.includes('ghi nhận thông tin đơn đổi')) {
      break;
    }
    if (lastAskPhotoIdx === -1 && (t.includes('tem mác') || t.includes('nguyên tem') || t.includes('xin ảnh'))) {
      lastAskPhotoIdx = i;
    }
    if (t.includes('đổi size gì') || t.includes('đổi sang size')) {
      askedWhichSize = true;
    }
  }

  if (lastAskPhotoIdx === -1 && !askedWhichSize) return null;

  // Check if customer already stated a target size in an earlier message after the shop asked for photo
  let priorTargetSize = '';
  if (!mentionsTargetSize && lastAskPhotoIdx >= 0) {
    for (let i = messages.length - 2; i > lastAskPhotoIdx; i--) {
      const m = messages[i];
      if (m?.sender !== 'customer') continue;
      const pm = (m.text || '').toLowerCase().match(/(?<![\p{L}\p{N}])(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)(?![\p{L}\p{N}])/iu);
      if (pm) {
        priorTargetSize = pm[1].toUpperCase();
        break;
      }
    }
  }
  const hasAnyTargetSize = mentionsTargetSize || Boolean(priorTargetSize);

  const isShortAck = /^(đây|đây ạ|đây shop|gửi shop|em gửi|mình gửi|ảnh đây|ok|dạ|vâng)\b/i.test(normMsg);
  const isShortPhotoMessage = hasMediaOnly || (hasTrailingMedia && normMsg.length <= 35);

  const recentMediaSinceAsk =
    lastAskPhotoIdx >= 0 &&
    messages.slice(lastAskPhotoIdx + 1).some((m) => m?.sender === 'customer' && Boolean(m.hasMedia));

  const resolvedTarget = sizeMatch ? sizeMatch[1].toUpperCase() : priorTargetSize;
  const normOrderSize = String(currentOrderSize || '').trim().toUpperCase();
  const isDescribingCurrentSize =
    /(?:trên áo|của em|em thấy|đang là|đang mặc|hiện tại|vẫn là|mặc)\s*(?:đang|dag|là)?\s*(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)\s*(?:rồi|r|ạ)?/i.test(
      normMsg
    );
  const isSameAsCurrentOrderSize = Boolean(normOrderSize && resolvedTarget && resolvedTarget === normOrderSize);

  // If order is already S (smallest size) and customer asks for a smaller size ("Còn size nhỏ hơn nữa ạ")
  // or states they already have size S ("Của em thấy trên áo dag là size S rồi ạ"), explain S is the smallest size.
  if (normOrderSize === 'S' && (isDescribingCurrentSize || /(nhỏ hơn|bé hơn|size nhỏ|sz nhỏ)/i.test(normMsg))) {
    return {
      source: 'Policy: Size S đã là size nhỏ nhất',
      replyText:
        'Dạ hiện tại size S đã là size nhỏ nhất bên shop rồi ạ, bên mình chưa có size nhỏ hơn (như XS) để đổi xuống nữa ạ. Rất mong bạn thông cảm giúp shop nhé!',
    };
  }

  // Never confirm an exchange when customer is only stating what size they currently have (e.g. "trên áo đang là size S rồi ạ")
  // or when the matched size is identical to the order's existing size
  if (isDescribingCurrentSize || isSameAsCurrentOrderSize) {
    return null;
  }

  if ((askedWhichSize || (lastAskPhotoIdx >= 0 && (historyState.alreadyReceivedTagPhoto || isShortPhotoMessage))) && hasAnyTargetSize) {
    return {
      source: 'Policy: Xác nhận đổi size',
      resolvedSize: resolvedTarget,
      replyText:
        'Dạ, shop đã hỗ trợ đổi size thành công cho mình rồi ạ, hiện tại bộ phận xử lý đổi trả của shop đang hơi quá tải do lượng đơn tăng cao nên thời gian kiểm tra và xử lý có thể chậm hơn bình thường một chút ạ. Mong bạn thông cảm và chờ shop thêm nhé. Mình vui lòng đợi đơn hàng mới ship giao và đổi trả nhận sản phẩm size mới lại và không cần thao tác hoàn hàng, lưu ý chính sách đổi trả bên shop không nhận hỗ trợ phí vận chuyển nha ạ.',
    };
  }

  // Customer answered "E muốn đổi sz bé e cao 1m65 nặng 62kg" without specifying S/M/L/XL letter
  if (askedWhichSize && !mentionsTargetSize && /(sz bé|size bé|nhỏ hơn|to hơn|lớn hơn|\d{2,3}\s*kg|1m\d{1,2})/i.test(normMsg)) {
    const sizeHint = adviseSize(lastCustomerMessage, productContext);
    const suggested = sizeHint.matched ? sizeHint.reply : '';
    return {
      source: 'Policy: Gợi ý size cần đổi',
      replyText: suggested
        ? `${suggested} Bạn xác nhận giúp shop muốn đổi sang đúng size nào (S, M, L hay XL) để shop chốt hỗ trợ đổi cho mình luôn nhé ạ!`
        : 'Dạ bạn nhắn giúp shop chính xác tên size bạn muốn đổi (S, M, L hay XL) để shop chốt hỗ trợ đổi size cho mình luôn nhé ạ!',
    };
  }

  if (
    !askedWhichSize &&
    lastAskPhotoIdx >= 0 &&
    (!historyState.alreadyReceivedTagPhoto || recentMediaSinceAsk) &&
    (isShortPhotoMessage || recentMediaSinceAsk)
  ) {
    return {
      source: 'Policy: Hỏi size cần đổi',
      replyText: 'Dạ shop đã nhận được ảnh rồi ạ. Bạn muốn đổi sang size gì để shop hỗ trợ mình nhé ạ?',
    };
  }

  if (lastAskPhotoIdx >= 0 && !historyState.alreadyReceivedTagPhoto && !isShortPhotoMessage && isShortAck) {
    return {
      source: 'Policy: Nhắc gửi ảnh tem mác',
      replyText:
        'Dạ hiện shop chưa thấy hình ảnh gửi kèm ạ. Mình vui lòng gửi giúp shop ảnh sản phẩm còn nguyên tem mác để shop kiểm tra và hỗ trợ đổi size cho mình nhé ạ!',
    };
  }

  return null;
}

export function buildSafeReplyResponse(res, customerMessage, channel = 'tiktok') {
  const policyCheck = enforceChannelPolicy(res.replyText, channel);
  const safeText = policyCheck.replyText;
  const source =
    policyCheck.reasons.length > 0
      ? `${res.logEntry?.source || res.source} [Đã lọc chính sách ${channel === 'meta' ? 'Meta' : 'TikTok'}]`
      : res.logEntry?.source || res.source;

  return {
    ...res,
    replyText: safeText,
    logEntry: {
      ...res.logEntry,
      channel,
      source,
      customerMessage: customerMessage || res.logEntry?.customerMessage || '',
      replyText: safeText,
    },
  };
}

/**
 * Runs the full decision pipeline for a customer conversation.
 */
function normalizeForMatch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function selectProductImagesForReply({
  syncedProducts = [],
  productContext = '',
  orderContext = '',
  messages = [],
  lastCustomerMessage = '',
  replyText = '',
} = {}) {
  if (!Array.isArray(syncedProducts) || syncedProducts.length === 0) return [];

  // Don't re-attach if shop already sent media in the last 2 turns
  if (Array.isArray(messages) && messages.slice(-2).some((m) => m?.sender === 'shop' && m?.hasMedia)) {
    return [];
  }

  const combinedInput = `${lastCustomerMessage} ${replyText}`;
  const isSizeQuestion = /(size|sz|bảng size|cân nặng|chiều cao|\d{2,3}\s*kg|1m\d{1,2})/i.test(combinedInput);
  const shopTurns = Array.isArray(messages) ? messages.filter((m) => m?.sender === 'shop').length : 0;
  const isProductOrFirstTurn =
    shopTurns === 0 ||
    /(giá|bao nhiêu|mẫu|ảnh|hình|chất|vải|màu|form|xem|cận|^\.+$)/i.test(lastCustomerMessage || '');

  if (!isSizeQuestion && !isProductOrFirstTurn) return [];

  // Exclude generic backend catalog dump so we match the specific ad/chat/reply product
  const adOrChatContext = String(productContext || '').split('=== KHO SẢN PHẨM')[0] || '';
  const recentCustomerText = (messages || [])
    .filter((m) => m?.sender === 'customer')
    .slice(-3)
    .map((m) => m.text || '')
    .join(' ');
  const searchCorpus = normalizeForMatch(`${adOrChatContext} ${orderContext} ${recentCustomerText} ${replyText}`);
  if (!searchCorpus) return [];

  const corpusTokens = new Set(searchCorpus.split(' ').filter((t) => t.length >= 2));
  const stopWords = new Set(['ao', 'quan', 'dream', 'tears', 'local', 'brand', 'form', 'chat', 'vai', 'cao', 'cap', 'nam', 'nu', 'shop', 'gia', 'mau', 'size']);

  let bestProduct = null;
  let bestScore = 0;

  for (const prod of syncedProducts) {
    const imgs = Array.isArray(prod.images) ? prod.images.filter(Boolean) : [];
    if (imgs.length === 0 && !prod.sizeChartUrl) continue;

    const normName = normalizeForMatch(prod.name || '');
    const normSku = normalizeForMatch(prod.sku || '');
    let score = 0;

    // Exact MSP / code match (e.g., "lt11", "ap09", "qg6", "north atelier")
    const mspMatch = (prod.name || '').match(/msp\s*:\s*([a-z0-9\-\s]+)/i);
    if (mspMatch) {
      const mspNorm = normalizeForMatch(mspMatch[1]);
      if (mspNorm && searchCorpus.includes(mspNorm)) score += 10;
    }
    if (normSku && normSku.length >= 3 && searchCorpus.includes(normSku)) score += 8;

    const nameTokens = normName.split(' ').filter((t) => t.length >= 2 && !stopWords.has(t));
    for (const tok of nameTokens) {
      if (corpusTokens.has(tok)) score += 2;
    }

    if (score > bestScore) {
      bestScore = score;
      bestProduct = prod;
    }
  }

  if (!bestProduct || bestScore < 4) return [];

  const prodImgs = Array.isArray(bestProduct.images) ? bestProduct.images.filter(Boolean) : [];
  if (isSizeQuestion && bestProduct.sizeChartUrl) {
    const out = [bestProduct.sizeChartUrl];
    if (prodImgs[0] && prodImgs[0] !== bestProduct.sizeChartUrl) out.push(prodImgs[0]);
    return out;
  }

  return prodImgs.slice(0, 3);
}

export function extractExchangeFromConversation(conv = {}) {
  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  const targetRes = resolveTargetOrder({
    orders: conv.orders || [],
    orderContext: conv.orderContext || '',
    messages,
    lastCustomerMessage: conv.lastCustomerMessage || '',
  });
  const orderDetails = extractOrderDetails(
    conv.orderContext || '',
    targetRes.matched ? targetRes.order : null
  );
  let targetSize = '';

  for (let i = messages.length - 1; i >= 0; i--) {
    const txt = String(messages[i]?.text || '');
    const m = txt.match(/(?<![\p{L}\p{N}])(?:size|sz)?\s*(2xl|xxl|xl|s|m|l)(?![\p{L}\p{N}])/iu);
    if (m) {
      targetSize = m[1].toUpperCase();
      break;
    }
  }

  const isShopFault = messages.some(
    (m) =>
      m?.sender === 'customer' &&
      /(bị rách|hàng lỗi|lỗi sản phẩm|gửi nhầm|nhầm mẫu|sai mẫu|sai màu|không đúng màu|không đúng mẫu)/i.test(
        m.text || ''
      )
  );

  return {
    channel: 'TikTok',
    orderType: 'Đơn đổi',
    exchangeType: isShopFault ? 'shop_fault' : 'normal',
    targetSize,
    customerId: conv.customerId || conv.conversationId || '',
    customerName: conv.customerName || 'Khách hàng',
    phone: conv.phone || '',
    address: conv.address || '',
    platformOrderId: orderDetails.orderId || '',
    itemSpec: [orderDetails.itemSpec, targetSize ? `Đổi sang size ${targetSize}` : ''].filter(Boolean).join(' | '),
    note: conv.lastCustomerMessage || 'Lên đơn từ hội thoại đã gắn sao',
  };
}

export function pickMatchingOrderItemSpecs(detail = {}, hintText = '') {
  const items = Array.isArray(detail?.items) ? detail.items : [];
  if (items.length === 0) {
    const fallback = String(detail?.itemSpec || '').trim();
    return fallback ? [fallback] : [];
  }
  if (items.length === 1) {
    const single = String(items[0]?.spec || detail?.itemSpec || '').trim();
    return single ? [single] : [];
  }

  const rawHint = String(hintText || '').trim();
  if (/\b(?:tất cả|tat ca|cả\s*[23]|ca\s*[23]|cả\s*hai|ca\s*hai|cả\s*ba|ca\s*ba|cả\s*đơn|ca\s*don|đổi\s*hết|doi\s*het)\b/i.test(rawHint)) {
    return items.map((i) => String(i?.spec || '').trim()).filter(Boolean);
  }

  const normHint = normalizeForMatch(rawHint);
  if (!normHint) {
    const first = String(items[0]?.spec || detail?.itemSpec || '').trim();
    return first ? [first] : [];
  }

  const hintTokens = new Set(normHint.split(' ').filter((t) => t.length >= 2));
  const colorTokens = new Set(['trang', 'den', 'kem', 'be', 'xam', 'ghi', 'nau', 'xanh', 'do', 'hong', 'tieu']);

  const scored = items.map((item) => {
    const itemNorm = normalizeForMatch(`${item.spec || ''} ${item.name || ''} ${item.variant || ''} ${item.sku || ''}`);
    const itemTokens = itemNorm.split(' ').filter((t) => t.length >= 2);
    let score = 0;
    for (const tok of itemTokens) {
      if (hintTokens.has(tok)) {
        score += colorTokens.has(tok) ? 4 : 1;
      }
    }
    return { spec: String(item?.spec || '').trim(), score };
  });

  const strongMatches = scored.filter((s) => s.score >= 4 && s.spec);
  if (strongMatches.length >= 2) {
    return strongMatches.map((s) => s.spec);
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]?.spec || String(detail?.itemSpec || '').trim();
  return top ? [top] : [];
}

/**
 * Replaces the color and/or size segment inside a short SKU spec
 * (e.g. "NW3 - XANH THAN ĐẬM - S" + color "Đen" -> "NW3 - ĐEN - S").
 * @param {string} spec
 * @param {string} [targetColor='']
 * @param {string} [targetSize='']
 * @returns {string}
 */
export function applyExchangeColorAndSize(spec, targetColor = '', targetSize = '') {
  const raw = String(spec || '').trim();
  if (!raw) return '';

  const sizeRe = /^(2XL|XXL|XL|XS|S|M|L)$/i;
  let parts = raw.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) parts = [raw];

  const cleanColor = String(targetColor || '').trim();
  if (cleanColor) {
    const colorUpper = cleanColor.toLocaleUpperCase('vi-VN');
    if (parts.length >= 3) {
      const last = parts[parts.length - 1];
      if (sizeRe.test(last)) {
        parts = [parts[0], colorUpper, last];
      } else {
        parts = [parts[0], colorUpper];
      }
    } else if (parts.length === 2) {
      if (sizeRe.test(parts[1])) {
        parts = [parts[0], colorUpper, parts[1]];
      } else {
        parts = [parts[0], colorUpper];
      }
    } else {
      parts = [parts[0], colorUpper];
    }
  }

  const cleanSize = String(targetSize || '').trim();
  if (cleanSize) {
    const sizeUpper = cleanSize.toUpperCase();
    if (parts.length >= 2 && sizeRe.test(parts[parts.length - 1])) {
      parts[parts.length - 1] = sizeUpper;
    } else {
      parts.push(sizeUpper);
    }
  }

  return parts.join(' - ');
}

export function pickMatchingOrderItemSpec(detail = {}, hintText = '') {
  return pickMatchingOrderItemSpecs(detail, hintText).join(' , ');
}

function buildRewrittenQuery(messages = [], lastCustomerMessage = '', productContext = '') {
  const recentCustomer = (Array.isArray(messages) ? messages : [])
    .filter((m) => m?.sender === 'customer' && m?.text)
    .slice(-3)
    .map((m) => String(m.text).trim());
  const taggedProduct = String(productContext || '').split('=== KHO SẢN PHẨM')[0].trim();
  const base = recentCustomer.length > 0 ? recentCustomer.join(' ') : String(lastCustomerMessage || '').trim();
  return [base, taggedProduct.slice(0, 180)].filter(Boolean).join(' ').trim();
}

function filterRelevantProductCatalog(productContext = '', queryText = '', topK = 3) {
  const raw = String(productContext || '').trim();
  if (!raw) return '';
  const match = raw.match(/(===\s*KHO SẢN PHẨM[^=\n]*===\s*\n?)([\s\S]*)$/i);
  if (!match) return raw;

  const prefix = raw.slice(0, match.index).trim();
  const header = match[1].trim();
  const lines = match[2]
    .split('\n')
    .map((l) => l.replace(/\|\s*Tồn:\s*\d+\s*/gi, '').trim())
    .filter(Boolean);

  if (lines.length <= topK) {
    return [prefix, header, ...lines].filter(Boolean).join('\n');
  }

  const normQuery = normalizeForMatch(`${prefix} ${queryText}`);
  const qTokens = new Set(normQuery.split(' ').filter((t) => t.length >= 2));

  const scored = lines.map((line, idx) => {
    const normLine = normalizeForMatch(line);
    let score = 0;
    for (const tok of normLine.split(' ')) {
      if (tok.length >= 2 && qTokens.has(tok)) score += 1;
    }
    return { line, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const topLines = scored.slice(0, topK).map((s) => s.line);
  return [prefix, `${header} (Top ${topLines.length} SP liên quan nhất)`, ...topLines]
    .filter(Boolean)
    .join('\n');
}

function resolveExchangeWindowDays(settings = {}, kbChunks = []) {
  const sources = [
    settings?.tiktokPrompt,
    settings?.shopPrompt,
    settings?.shopFaq,
    ...(Array.isArray(kbChunks) ? kbChunks.map((c) => `${c?.title || ''} ${c?.answer || ''}`) : []),
  ]
    .filter(Boolean)
    .join('\n');

  const m = sources.match(
    /(?:đổi\s*(?:\/?\s*trả|size|hàng)?|bảo\s*hành|hạn\s*đổi)[^\n.]{0,45}?(?:trong\s*(?:vòng\s*)?|tối\s*đa\s*|hạn\s*)(\d{1,2})\s*ngày/i
  );
  if (m) {
    const parsed = Number(m[1]);
    if (parsed >= 1 && parsed <= 90) return parsed;
  }
  return 15;
}

export async function runConversationPipeline({
  payload,
  settings,
  rules = [],
  kbChunks = [],
  learnedExamples = [],
  syncedProducts = [],
  messageHash = '',
  generateAiReply = null,
  verifyTagPhoto = null,
  lookupJtOrder = null,
  lookupOrderDeliveredDate = null,
  syncOrderToSheet = null,
}) {
  const {
    channel = 'tiktok',
    conversationId,
    customerId = '',
    customerName = 'Khách hàng',
    phone = '',
    address = '',
    messages = [],
    lastCustomerMessage = '',
    hasMediaOnly = false,
    hasTrailingMedia = false,
    imageUrls = [],
    productContext = '',
    orderContext = '',
  } = payload || {};

  const trailingCustomerMsgs = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.sender !== 'customer') break;
    if (messages[i]?.text) trailingCustomerMsgs.unshift(messages[i].text);
  }
  const matchInputText =
    trailingCustomerMsgs.length > 1 ? trailingCustomerMsgs.join(' ') : lastCustomerMessage;

  const orders = Array.isArray(payload?.orders) ? payload.orders : [];
  const initialTargetRes = resolveTargetOrder({
    orders,
    orderContext,
    messages,
    lastCustomerMessage,
  });
  const orderDetails = extractOrderDetails(
    orderContext,
    initialTargetRes.matched ? initialTargetRes.order : null
  );
  const effectiveCustomerId = customerId || conversationId || '';
  const historyState = getConversationHistoryState(messages);
  const hasGemini = Boolean(settings.useGeminiFallback && settings.geminiApiKey);

  async function checkExchangeOrderEligibility(detectedItem = '') {
    const res = resolveTargetOrder({
      orders,
      orderContext,
      messages,
      lastCustomerMessage,
      detectedItem,
    });
    const targetOrderText = [res.order?.rawText, res.order?.itemName, orderContext].filter(Boolean).join(' ');
    if (/\bxả\s*kho\b/i.test(targetOrderText)) {
      const replyText =
        'Dạ rất tiếc sản phẩm này thuộc chương trình Xả Kho nên shop không hỗ trợ đổi hàng ạ. Nếu mình không ưng hoặc sản phẩm có vấn đề, bạn vui lòng tạo yêu cầu trả hàng/hoàn tiền trực tiếp trên app TikTok giúp shop nhé ạ!';
      return {
        stopResponse: buildSafeReplyResponse(
          {
            action: 'reply',
            source: 'rule',
            ruleName: 'Policy: Hàng Xả Kho không hỗ trợ đổi',
            replyText,
            conversationId,
            messageHash,
            logEntry: {
              type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
              source: 'Policy: Hàng Xả Kho không hỗ trợ đổi',
              customerMessage: lastCustomerMessage,
              replyText,
            },
          },
          lastCustomerMessage,
          channel
        ),
      };
    }
    if (res.needsOrderId) {
      const alreadyAskedOrderId = messages
        .slice(0, -1)
        .some((m) => m?.sender === 'shop' && /(mã đơn hàng|order id)/i.test(m.text || ''));
      if (alreadyAskedOrderId) {
        return {
          stopResponse: {
            action: 'handoff',
            reason: 'Khách có nhiều đơn hàng và chưa xác định rõ mã đơn cần đổi, cần nhân viên kiểm tra trực tiếp',
          },
        };
      }
      const replyText =
        'Dạ do mình có nhiều đơn hàng tại shop, bạn gửi giúp shop mã đơn hàng (Order ID) hoặc thẻ đơn bạn muốn đổi để shop kiểm tra đúng đơn hỗ trợ mình nhé ạ!';
      return {
        stopResponse: buildSafeReplyResponse(
          {
            action: 'reply',
            source: 'rule',
            ruleName: 'Policy: Hỏi mã đơn hàng cần đổi',
            replyText,
            conversationId,
            messageHash,
            logEntry: {
              type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
              source: 'Policy: Hỏi mã đơn hàng cần đổi',
              conversationId,
              customerName,
              customerMessage: lastCustomerMessage || '[Hình ảnh]',
              replyText,
            },
          },
          lastCustomerMessage,
          channel
        ),
      };
    }
    if (res.matched && res.order) {
      const ord = res.order;
      if (hasActiveOrCompletedRefund(ord.refundStatus)) {
        return {
          stopResponse: {
            action: 'handoff',
            reason: `Đơn #${ord.orderId || '?'} đã có lịch sử Trả hàng/hoàn tiền ("${ord.refundStatus}"), cần nhân viên kiểm tra trước khi đổi.`,
          },
        };
      }
      const exchangeWindowDays = resolveExchangeWindowDays(settings, kbChunks);
      const days = daysSinceOrder(ord.orderDate);
      if (/đã giao|đã hoàn thành/i.test(ord.status || '')) {
        let deliveredDate = ord.deliveredDate || '';
        const lookupThreshold = Math.max(3, exchangeWindowDays - 7);
        if (!deliveredDate && (days === null || days > lookupThreshold) && typeof lookupOrderDeliveredDate === 'function' && ord.orderId) {
          deliveredDate = await lookupOrderDeliveredDate(ord.orderId).catch(() => '');
          if (deliveredDate) ord.deliveredDate = deliveredDate;
        }
        const deliveredDays = deliveredDate ? daysSinceOrder(deliveredDate) : null;
        if (deliveredDays !== null && deliveredDays > exchangeWindowDays) {
          return {
            stopResponse: {
              action: 'handoff',
              reason: `Đơn #${ord.orderId || '?'} đã giao thành công ngày ${deliveredDate} (cách đây ${deliveredDays} ngày — quá hạn đổi trả ${exchangeWindowDays} ngày). Cần nhân viên kiểm tra/từ chối.`,
            },
          };
        }
        if (deliveredDays === null && days !== null && days > exchangeWindowDays) {
          return {
            stopResponse: {
              action: 'handoff',
              reason: `Đơn #${ord.orderId || '?'} đặt ngày ${ord.orderDate} (cách đây ${days} ngày — ngày đặt hàng). Cần nhân viên kiểm tra ngày giao thực tế trong Chi tiết kho vận xem còn hạn đổi ${exchangeWindowDays} ngày không.`,
            },
          };
        }
      }
      return { order: ord };
    }
    return { order: null };
  }

  // 0.1 Meta Fanpage: capture new order or exchange order into Google Sheet when phone + address are provided
  if (channel === 'meta' && typeof syncOrderToSheet === 'function' && !isDeliveryQuery(lastCustomerMessage)) {
    const msgPhoneMatch = (lastCustomerMessage || '').match(/(?:\+?84|0)(?:[\s.\-_]*\d){8,10}/);
    const effectivePhone = phone || (msgPhoneMatch ? msgPhoneMatch[0].replace(/[\s.\-_]/g, '') : '');
    const effectiveAddress =
      address ||
      (/(?:địa chỉ|số\s+\d+|phường|xã|quận|huyện|tp\.|thành phố|tỉnh)/i.test(lastCustomerMessage || '')
        ? lastCustomerMessage
        : '');
    const hasOrderOrExchangeIntent = messages.some((m) =>
      /(đặt|mua|chốt|lên đơn|gửi về|đổi|sđt|địa chỉ)/i.test(m?.text || '')
    );

    if (effectivePhone && effectiveAddress && hasOrderOrExchangeIntent) {
      const orderType = isExchangeOrderInChat(messages) ? 'Đơn đổi' : 'Đơn mới';
      const sheetRes = await syncOrderToSheet({
        channel: 'Meta',
        orderType,
        customerId: effectiveCustomerId,
        customerName,
        phone: effectivePhone,
        address: effectiveAddress,
        platformOrderId: '',
        itemSpec: productContext || '',
        note: lastCustomerMessage,
      }).catch(() => null);

      if (sheetRes?.created) {
        const confirmReply =
          orderType === 'Đơn đổi'
            ? 'Dạ shop đã ghi nhận đầy đủ thông tin đơn đổi của mình rồi ạ! Shop sẽ lên đơn qua J&T Express và gửi đổi cho mình trong thời gian sớm nhất nhé ạ.'
            : 'Dạ shop đã ghi nhận thông tin đặt hàng của mình rồi ạ! Shop sẽ lên đơn và gửi qua J&T Express cho mình trong thời gian sớm nhất nhé ạ.';
        return buildSafeReplyResponse(
          {
            action: 'reply',
            source: 'sheet_order_capture',
            replyText: confirmReply,
            conversationId,
            messageHash,
            logEntry: {
              type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
              source: `Google Sheet (${orderType})`,
              conversationId,
              customerName,
              customerMessage: lastCustomerMessage,
              replyText: confirmReply,
            },
          },
          lastCustomerMessage,
          channel
        );
      }
    }
  }

  // 0. Size-exchange multi-turn follow-up
  const exchangeFollowup =
    settings.useBuiltinExchangeFlow !== false
      ? evaluateExchangeFollowup(
        messages,
        lastCustomerMessage,
        hasMediaOnly,
        hasTrailingMedia,
        productContext,
        orderDetails?.size || ''
      )
      : null;
  if (exchangeFollowup) {
    const alreadyConfirmedTagEarlier = messages
      .slice(0, -1)
      .some((m) => m?.sender === 'shop' && /đã nhận được ảnh/i.test(m.text || ''));
    const isOrderScreenshotTurn = /\b(order\s*id|mã\s*đơn|đơn\s*hàng)\b/i.test(lastCustomerMessage || '');

    const shouldVerifyTag =
      !alreadyConfirmedTagEarlier &&
      !isOrderScreenshotTurn &&
      (exchangeFollowup.source === 'Policy: Hỏi size cần đổi' ||
        exchangeFollowup.source === 'Policy: Xác nhận đổi size') &&
      Array.isArray(imageUrls) &&
      imageUrls.length > 0 &&
      Boolean(settings.useGeminiFallback && settings.geminiApiKey) &&
      typeof verifyTagPhoto === 'function';

    let detectedItemFromPhoto = '';
    if (shouldVerifyTag) {
      const tagCheck = await verifyTagPhoto({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        imageUrls,
      }).catch(() => ({ hasTag: 'skipped', reason: 'error' }));
      detectedItemFromPhoto = tagCheck?.detectedItem || '';

      if (tagCheck?.hasTag === 'no') {
        return buildSafeReplyResponse(
          {
            action: 'reply',
            source: 'rule',
            ruleName: 'Policy: Nhắc chụp rõ tem mác',
            replyText:
              'Dạ shop đã nhận được ảnh, nhưng chưa thấy rõ phần tem mác/tag của sản phẩm ạ. Mình vui lòng chụp cận giúp shop ảnh sản phẩm còn nguyên tem mác (tag giấy hoặc tem cổ áo) để shop kiểm tra và hỗ trợ đổi size cho mình nhé ạ!',
            conversationId,
            messageHash,
            logEntry: {
              type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
              source: 'Policy: Nhắc chụp rõ tem mác (Vision)',
              conversationId,
              customerName,
              customerMessage: lastCustomerMessage || '[Hình ảnh]',
              replyText:
                'Dạ shop đã nhận được ảnh, nhưng chưa thấy rõ phần tem mác/tag của sản phẩm ạ. Mình vui lòng chụp cận giúp shop ảnh sản phẩm còn nguyên tem mác (tag giấy hoặc tem cổ áo) để shop kiểm tra và hỗ trợ đổi size cho mình nhé ạ!',
            },
          },
          lastCustomerMessage,
          channel
        );
      }

      if (tagCheck?.hasTag === 'unclear') {
        return {
          action: 'reply',
          source: 'rule',
          ruleName: 'Policy: Yêu cầu ảnh rõ tem mác',
          confidence: 'medium',
          shouldStar: true,
          replyText:
            'Dạ ảnh mình gửi hơi mờ/chưa thấy rõ phần tem mác ạ. Mình vui lòng chụp lại giúp shop ảnh rõ nét phần tem mác/tag của sản phẩm thì shop mới hỗ trợ đổi hàng cho mình được nhé ạ!',
          conversationId,
          messageHash,
          logEntry: {
            type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
            source: 'Policy: Yêu cầu ảnh rõ tem mác',
            customerMessage: lastCustomerMessage || '[Hình ảnh]',
            replyText:
              'Dạ ảnh mình gửi hơi mờ/chưa thấy rõ phần tem mác ạ. Mình vui lòng chụp lại giúp shop ảnh rõ nét phần tem mác/tag của sản phẩm thì shop mới hỗ trợ đổi hàng cho mình được nhé ạ!',
          },
        };
      }
    }

    const eligibility = await checkExchangeOrderEligibility(detectedItemFromPhoto);
    if (eligibility.stopResponse) {
      return eligibility.stopResponse;
    }
    const resolvedOrderDetails = eligibility.order
      ? extractOrderDetails(orderContext, eligibility.order)
      : orderDetails;

    const targetSizeMatch = (lastCustomerMessage || '').match(/(?<![\p{L}\p{N}])(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)(?![\p{L}\p{N}])/iu);
    const requestedTargetSize = exchangeFollowup.resolvedSize || (targetSizeMatch ? targetSizeMatch[1].toUpperCase() : '');
    const orderTextForSizeCheck = [resolvedOrderDetails?.itemSpec, eligibility.order?.rawText, eligibility.order?.itemName, orderContext].filter(Boolean).join(' ');
    const isNoSizeSProduct = /\b(set\s*bộ|bộ\s*nỉ|bn1|hoodie|hd\d*|quần\s*nỉ|qn\d*|nw(?:[6-9]|\d{2,}))\b|m\s*\(\s*dưới\s*60\s*kg\s*\)/i.test(orderTextForSizeCheck);
    if (exchangeFollowup.source === 'Policy: Xác nhận đổi size' && requestedTargetSize === 'S' && isNoSizeSProduct) {
      const replyText =
        'Dạ rất tiếc mẫu Set Bộ / sản phẩm này chỉ có từ size M đến XL (size M là nhỏ nhất cho người dưới 60kg), không có size S ạ.';
      return buildSafeReplyResponse(
        {
          action: 'reply',
          source: 'rule',
          ruleName: 'Policy: Sản phẩm không có size S',
          replyText,
          conversationId,
          messageHash,
          logEntry: {
            type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
            source: 'Policy: Sản phẩm không có size S',
            customerMessage: lastCustomerMessage,
            replyText,
          },
        },
        lastCustomerMessage,
        channel
      );
    }

    if (exchangeFollowup.source === 'Policy: Xác nhận đổi size' && typeof syncOrderToSheet === 'function') {
      const sizeMatch = (lastCustomerMessage || '').match(/(?<![\p{L}\p{N}])(?:size|sz)?\s*(s|m|l|xl|2xl|xxl)(?![\p{L}\p{N}])/iu);
      const targetSize = exchangeFollowup.resolvedSize || (sizeMatch ? sizeMatch[1].toUpperCase() : '');
      const isShopFault = messages.some(
        (m) =>
          m?.sender === 'customer' &&
          /(bị rách|hàng lỗi|lỗi sản phẩm|gửi nhầm|nhầm mẫu|sai mẫu|sai màu|không đúng màu|không đúng mẫu)/i.test(
            m.text || ''
          )
      );
      await syncOrderToSheet({
        channel: channel === 'meta' ? 'Meta' : 'TikTok',
        orderType: 'Đơn đổi',
        exchangeType: isShopFault ? 'shop_fault' : 'normal',
        targetSize,
        customerId: effectiveCustomerId,
        customerName,
        phone,
        address,
        platformOrderId: resolvedOrderDetails.orderId,
        itemSpec: [resolvedOrderDetails.itemSpec, targetSize ? `Đổi sang size ${targetSize}` : ''].filter(Boolean).join(' | '),
        note: lastCustomerMessage,
      }).catch(() => { });
    }

    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'rule',
        ruleName: exchangeFollowup.source,
        replyText: exchangeFollowup.replyText,
        shouldStar:
          channel === 'tiktok' &&
          (exchangeFollowup.source === 'Policy: Xác nhận đổi size' ||
            exchangeFollowup.source === 'Policy: Nhắc lại xác nhận đổi size'),
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: exchangeFollowup.source,
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage || '[Hình ảnh / Media]',
          replyText: exchangeFollowup.replyText,
        },
      },
      lastCustomerMessage || '[Hình ảnh / Media]',
      channel
    );
  }

  // 1. Static Human Handoff conditions
  const shopAskedForPhotoRecently = messages
    .filter((m) => m?.sender === 'shop')
    .slice(-2)
    .some((m) => /(xin ảnh|gửi.*ảnh|chụp.*ảnh|tem mác|video)/i.test(m?.text || ''));
  const allowGeminiVisionMedia =
    hasGemini &&
    Array.isArray(imageUrls) &&
    imageUrls.length > 0 &&
    (shopAskedForPhotoRecently || settings.useBuiltinExchangeFlow === false);

  const handoffCheck = evaluateHandoff({
    lastMessageText: lastCustomerMessage,
    hasMediaOnly,
    handoffKeywords: settings.handoffKeywords,
    handoffOnMediaOnly: allowGeminiVisionMedia || hasGemini ? false : settings.handoffOnMediaOnly,
  });
  if (handoffCheck.shouldHandoff) {
    return { action: 'handoff', reason: handoffCheck.reason };
  }

  // 1.2 Logistics ticket + delivery delay -> Handoff
  const hasLogisticsTicket = messages
    .slice(0, -1)
    .some((m) => /(phiếu dịch vụ|kho vận|j&t|ghn|ghtk|spx)/i.test(m.text || ''));
  if (
    hasLogisticsTicket &&
    /(chưa tới|chưa nhận|hôm rồi|ngày rồi|lâu quá|giao chậm|ship chậm|vẫn chưa)/i.test(lastCustomerMessage)
  ) {
    return {
      action: 'handoff',
      reason: 'Khách phản ánh đơn giao chậm sau khi đã tạo phiếu kho vận (cần nhân viên kiểm tra vận đơn)',
    };
  }

  // 1.3 Missing items / combo quantity mismatch -> Handoff
  if (
    /(combo|bộ|cái|chiếc|đơn).*(nhận được|chỉ có|có mỗi|thiếu)\s*\d+|(nhận được|chỉ có|có mỗi|thiếu)\s*\d+\s*(bộ|cái|chiếc)|thiếu hàng|giao thiếu/i.test(
      lastCustomerMessage
    )
  ) {
    return {
      action: 'handoff',
      reason: 'Khách báo nhận thiếu hàng / thiếu số lượng combo (cần nhân viên kiểm tra đóng gói)',
    };
  }

  // 1.5 Size Advisor (skip when disabled for white-label/multi-industry, or when Gemini AI is active and customer asks multiple non-size topics)
  const hasMultiTopicQuestion = /(chất vải|vải gì|giặt|ra màu|xù lông|co giãn|giá bao nhiêu|bao nhiêu tiền|freeship|địa chỉ|mấy ngày|bao lâu|combo|2\s*bộ|hai\s*bộ|2\s*size|hai\s*size|khác\s*size|ghi\s*chú|note)/i.test(
    lastCustomerMessage || ''
  );
  const sizeAdvice =
    settings.useBuiltinSizeAdvisor !== false && !(hasGemini && hasMultiTopicQuestion)
      ? adviseSize(lastCustomerMessage, productContext)
      : { matched: false };
  if (sizeAdvice.matched && sizeAdvice.reply) {
    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'size_chart',
        chartName: sizeAdvice.chartName,
        replyText: sizeAdvice.reply,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: `Bảng size: ${sizeAdvice.chartName}`,
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage,
          replyText: sizeAdvice.reply,
        },
      },
      lastCustomerMessage,
      channel
    );
  }

  // 1.7 J&T Express Lookup (for exchange orders or Meta/external orders when phone/orderId is available)
  const wantsJtLookup =
    typeof lookupJtOrder === 'function' &&
    isDeliveryQuery(lastCustomerMessage) &&
    (isExchangeOrderInChat(messages) || channel === 'meta' || /\b(don doi|don ngoai|j&t|jt)\b/i.test(lastCustomerMessage)) &&
    Boolean(phone || orderDetails.orderId || effectiveCustomerId);

  if (wantsJtLookup) {
    const jtResult = await lookupJtOrder({
      phone,
      orderId: orderDetails.orderId || '',
      cacheMinutes: settings.jtCacheMinutes ?? 5,
    }).catch(() => ({ found: false, authError: true }));

    const jtAdvice = adviseJtOrder(jtResult);
    if (jtAdvice.matched && jtAdvice.action === 'handoff') {
      return { action: 'handoff', reason: jtAdvice.handoffReason };
    }
    if (jtAdvice.matched && jtAdvice.action === 'reply' && jtAdvice.replyText) {
      return buildSafeReplyResponse(
        {
          action: 'reply',
          source: 'jt_tracking',
          replyText: jtAdvice.replyText,
          conversationId,
          messageHash,
          logEntry: {
            type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
            source: `J&T (${jtAdvice.normalizedStatus})`,
            conversationId,
            customerName,
            customerMessage: lastCustomerMessage,
            replyText: jtAdvice.replyText,
          },
        },
        lastCustomerMessage,
        channel
      );
    }
  }

  // 1.8 Order Status Advisor (skip "not yet delivered" if shop already received tag photo or confirmed exchange in chat)
  const orderAdvice = adviseOrderStatus({ lastCustomerMessage, messages, orderContext });
  if (
    orderAdvice.matched &&
    orderAdvice.reply &&
    !((historyState.alreadyReceivedTagPhoto || historyState.alreadyConfirmedExchange) && /chưa nhận được hàng/i.test(orderAdvice.reply))
  ) {
    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'order_status',
        replyText: orderAdvice.reply,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: `Đơn hàng (${orderAdvice.status})`,
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage,
          replyText: orderAdvice.reply,
        },
      },
      lastCustomerMessage,
      channel
    );
  }

  // 2. Rules Engine (+ multi-turn KOC context & negation guard for cancel/refund & never repeat tag-photo request)
  let ruleResult = matchRule(matchInputText, rules, channel);
  if (
    ruleResult.matched &&
    (ruleResult.rule.id === 'rule-exchange-size' || ruleResult.rule.id === 'rule-change-before-receive') &&
    (historyState.alreadyReceivedTagPhoto || historyState.alreadyConfirmedExchange)
  ) {
    ruleResult = { matched: false };
  }
  // AI-first routing: when Gemini AI is active and the customer asks multiple intents in one message
  // (e.g., defect + size exchange + refund question, or wrong-size claim "mua size m mà gửi s"),
  // let Gemini synthesize a complete, context-aware answer instead of returning a rigid single-topic template.
  const intentCount = [
    /(bị lỗi|hàng lỗi|bị rách|rách rồi|lỗi đường may|gửi nhầm|nhầm mẫu|sai mẫu|sai màu|nhầm màu)/i.test(lastCustomerMessage || ''),
    /(đổi size|đổi sz|đổi sai|mặc rộng|mặc chật|chật quá|rộng quá)/i.test(lastCustomerMessage || ''),
    /(đổi màu|màu khác|sang màu)/i.test(lastCustomerMessage || ''),
    /(hoàn hàng|hoàn tiền|trả hàng|hoàn à|có hoàn|được hoàn)/i.test(lastCustomerMessage || ''),
    /(?:mua|đặt|chọn)\s*(?:size|sz)?\s*[a-z0-9]*\s*mà\s*(?:gửi|giao|nhận)|(?:sai|nhầm)\s*(?:size|sz)/i.test(lastCustomerMessage || ''),
  ].filter(Boolean).length;
  const isCompoundAfterSalesQuery =
    intentCount >= 2 ||
    /(?:mua|đặt|chọn)\s*(?:size|sz)?\s*[a-z0-9]*\s*mà\s*(?:gửi|giao|nhận)|(?:sai|nhầm)\s*(?:size|sz)/i.test(lastCustomerMessage || '');

  if (
    hasGemini &&
    ruleResult.matched &&
    isCompoundAfterSalesQuery &&
    ['rule-exchange-damaged', 'rule-exchange-size', 'rule-refund', 'rule-refund-return', 'rule-defect-wrong-item'].includes(ruleResult.rule.id)
  ) {
    ruleResult = { matched: false };
  }
  if (
    ruleResult.matched &&
    (ruleResult.rule.id === 'rule-cancel-order' ||
      ruleResult.rule.id === 'rule-refund' ||
      ruleResult.rule.id === 'rule-refund-return') &&
    /(?:không muốn|k muốn|ko muốn|chứ không phải|chứ k phải|chứ ko phải|không phải|đừng)\s+(?:hủy|huỷ|hoàn|trả)/i.test(
      lastCustomerMessage
    )
  ) {
    ruleResult = { matched: false };
  }
  if (
    hasGemini &&
    ruleResult.matched &&
    ['rule-stock', 'rule-greeting', 'rule-thanks', 'rule-5star-thanks'].includes(ruleResult.rule.id) &&
    ((lastCustomerMessage || '').trim().length > 35 || hasMultiTopicQuestion)
  ) {
    ruleResult = { matched: false };
  }
  if (
    historyState.alreadyConfirmedExchange &&
    /(đợi ship|lấy hàng|gửi đơn khác|hay hoàn|đặt đơn khác|đổi luôn|giao đồ mới|trả.*ship|đúng k|đúng không|vậy là)/i.test(
      lastCustomerMessage
    )
  ) {
    const replyText =
      'Dạ không cần hoàn hàng trên app hay đợi hàng về shop đâu ạ! Shop đã tạo đơn đổi size mới gửi đi rồi — khi shipper giao đơn mới tới, mình nhận sản phẩm size mới và đưa lại sản phẩm cũ cho shipper mang về giúp shop (đổi trực tiếp 1-1 với shipper, không cần thao tác hoàn hàng/hoàn tiền) ạ!';
    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'rule',
        ruleName: 'Policy: Giải thích đổi 1-1 trực tiếp với shipper',
        replyText,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: 'Policy: Giải thích đổi 1-1 trực tiếp với shipper',
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage,
          replyText,
        },
      },
      lastCustomerMessage,
      channel
    );
  }
  if (!ruleResult.matched && Array.isArray(messages) && messages.length > 1) {
    const kocRule = rules.find((r) => r.id === 'rule-koc' && r.enabled !== false);
    const alreadySentKocReply = messages.some(
      (m) => m.sender === 'shop' && /duyệt KOC|mẫu miễn phí/i.test(m.text || '')
    );
    const customerMentionedKocEarlier = messages.some(
      (m) =>
        m.sender === 'customer' &&
        /\b(koc|kol|xin mẫu|booking|hợp tác.*review|kênh em|link kênh)\b/i.test(m.text || '')
    );
    if (kocRule && !alreadySentKocReply && customerMentionedKocEarlier) {
      ruleResult = { matched: true, rule: kocRule, reply: kocRule.reply };
    }
  }
  if (ruleResult.matched) {
    if (ruleResult.rule.id === 'rule-exchange-size' && channel === 'tiktok') {
      const eligibility = await checkExchangeOrderEligibility();
      if (eligibility.stopResponse) {
        return eligibility.stopResponse;
      }
    }
    let replyText = ruleResult.reply;
    const isDefectWithMedia =
      (ruleResult.rule.id === 'rule-defect-wrong-item' || ruleResult.rule.id === 'rule-exchange-damaged') &&
      (hasTrailingMedia || messages.some((m) => m?.sender === 'customer' && Boolean(m.hasMedia)));
    if (isDefectWithMedia) {
      replyText =
        'Dạ, shop rất xin lỗi mình vì sự cố hàng lỗi/gửi nhầm mẫu ạ! Shop đã nhận được hình ảnh mình gửi, trường hợp này mình muốn đổi về đúng sản phẩm như trên mẫu sẽ hoàn toàn KHÔNG mất phí đổi ạ. Nhân viên shop đang kiểm tra và hỗ trợ đổi miễn phí ngay cho mình nhé ạ!';
    }
    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'rule',
        ruleId: ruleResult.rule.id,
        ruleName: ruleResult.rule.name,
        replyText,
        shouldStar: channel === 'tiktok' && isDefectWithMedia,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: `Rule: ${ruleResult.rule.name}`,
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage,
          replyText,
        },
      },
      lastCustomerMessage,
      channel
    );
  }

  // 2.1 Deterministic size-exchange fallback (runs only when built-in exchange flow is enabled and Rules Engine didn't match)
  if (
    settings.useBuiltinExchangeFlow !== false &&
    channel === 'tiktok' &&
    !(hasGemini && isCompoundAfterSalesQuery) &&
    !historyState.alreadyAskedForTagPhoto &&
    !historyState.alreadyReceivedTagPhoto &&
    !historyState.alreadyConfirmedExchange &&
    !isDeliveryQuery(matchInputText) &&
    !/(khiếu nại|1 sao|bị rách|rách rồi|bị lỗi|hàng lỗi|gửi nhầm|nhầm mẫu|sai mẫu|sai size|sai sz|nhầm size|nhầm sz|(?:mua|đặt|chọn)\s*(?:size|sz)?\s*[a-z0-9]*\s*mà\s*(?:gửi|giao|nhận)|mất tem|hủy đơn|hoàn hàng|hoàn tiền)/i.test(
      matchInputText
    ) &&
    (/(đổi\s*(?:size|sz|sai|kích\s*cỡ)|mặc\s*(?:rộng|chật)|hơi\s*(?:rộng|chật|ngắn)|(?:to|rộng|chật|bé|nhỏ)\s*(?:quá|như))/i.test(
      matchInputText
    ) ||
      (/(muốn đổi|cần đổi|đổi giúp|đổi lại)/i.test(matchInputText) &&
        /(size|sz|sai|xl|xxl|to|nhỏ|rộng|chật|ngắn|dài)/i.test(matchInputText)))
  ) {
    const eligibility = await checkExchangeOrderEligibility();
    if (eligibility.stopResponse) {
      return eligibility.stopResponse;
    }
    const replyText =
      'Sản phẩm được đổi/trả trong vòng 15 ngày tính từ ngày nhận hàng, sản phẩm cần còn nguyên tình trạng ban đầu, chưa qua sử dụng, chưa giặt tẩy, chưa chỉnh sửa và còn đầy đủ tem/tag/phụ kiện nếu có (lưu ý đổi size theo nhu cầu có thu phí ship ạ). Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác ạ.';
    return buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'rule',
        ruleName: 'Khách muốn đổi size (đã nhận hàng)',
        replyText,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: 'Rule: Khách muốn đổi size (đã nhận hàng)',
          conversationId,
          customerName,
          customerMessage: matchInputText,
          replyText,
        },
      },
      matchInputText,
      channel
    );
  }

  // 2.5 Local Knowledge-Base (offline-only fallback when Gemini AI is off; when Gemini is active, kbChunks are fed directly to Gemini)
  const isClarification =
    /^(không|k\b|ko\b|ý mình|ý em|nhầm|không phải|k phải)/i.test((lastCustomerMessage || '').trim()) ||
    /(chứ không phải|chứ k phải|chứ ko phải)/i.test(lastCustomerMessage || '');

  const rewrittenQuery = buildRewrittenQuery(messages, lastCustomerMessage, productContext);

  if (!hasGemini && settings.useLocalKb !== false && !isClarification) {
    const minKbScore = settings.kbMinScore ?? 0.45;
    const kbResult = searchKnowledgeBase(rewrittenQuery || lastCustomerMessage, kbChunks, {
      productContext,
      minScore: minKbScore,
      channel,
    });
    const isDuplicateExchangeKb =
      kbResult.matched &&
      (historyState.alreadyReceivedTagPhoto || historyState.alreadyConfirmedExchange) &&
      /(xin ảnh.*tem mác|chưa nhận được hàng)/i.test(kbResult.answer || '');
    if (kbResult.matched && kbResult.answer && !isDuplicateExchangeKb) {
      return buildSafeReplyResponse(
        {
          action: 'reply',
          source: 'local_kb',
          docName: kbResult.docName,
          score: kbResult.score,
          replyText: kbResult.answer,
          conversationId,
          messageHash,
          logEntry: {
            type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
            source: `Tài liệu: ${kbResult.docName} (${kbResult.score})`,
            conversationId,
            customerName,
            customerMessage: lastCustomerMessage,
            replyText: kbResult.answer,
          },
        },
        lastCustomerMessage,
        channel
      );
    }
  }

  // Note: Learned examples are NO LONGER replayed verbatim offline (prevents cross-customer leaks).
  // They are used exclusively for style/tone guidance in Gemini AI.

  // 3. Google Gemini AI
  if (!hasGemini || typeof generateAiReply !== 'function') {
    return {
      action: 'skip',
      reason: 'no_rule_and_no_ai',
      detail: settings.geminiApiKey
        ? 'Không khớp Rule và đã tắt Gemini fallback'
        : 'Không khớp Rule và chưa nhập Gemini API Key',
    };
  }

  if (
    channel === 'tiktok' &&
    /(đổi\s*(?:sang|qua|thành|lại|về)?\s*(?:size|sz|hàng|mẫu|màu)|bị\s*rách|hàng\s*lỗi|gửi\s*nhầm|sai\s*màu|nhầm\s*mẫu|sai\s*mẫu)/i.test(
      matchInputText || ''
    )
  ) {
    const eligibility = await checkExchangeOrderEligibility();
    if (eligibility.stopResponse) {
      return eligibility.stopResponse;
    }
  }

  try {
    const baseSettings = { ...settings, channel };
    const effectiveSettings =
      channel === 'meta' && (baseSettings.metaConsultationFlow || baseSettings.metaProductCatalog)
        ? {
          ...baseSettings,
          shopFaq: [
            baseSettings.metaConsultationFlow ? `=== QUY TRÌNH TƯ VẤN META ===\n${baseSettings.metaConsultationFlow}` : '',
            baseSettings.metaProductCatalog ? `=== DANH MỤC SẢN PHẨM META ===\n${baseSettings.metaProductCatalog}` : '',
            baseSettings.shopFaq || '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        }
        : baseSettings;

    const filteredProductContext = filterRelevantProductCatalog(productContext, `${rewrittenQuery} ${orderContext}`, 3);

    const aiResult = await generateAiReply({
      apiKey: settings.geminiApiKey,
      model: settings.geminiModel,
      settings: effectiveSettings,
      conversation: { customerName, messages, productContext: filteredProductContext, orderContext, imageUrls },
      learnedExamples,
      kbChunks,
    });

    if (aiResult.shouldHandoff || !aiResult.reply || aiResult.confidence === 'low') {
      const reason =
        aiResult.handoffReason ||
        (aiResult.confidence === 'low'
          ? 'Gemini AI đánh giá độ tự tin thấp, cần nhân viên hỗ trợ trực tiếp'
          : 'Gemini AI đánh giá cần nhân viên hỗ trợ trực tiếp');
      return { action: 'handoff', reason };
    }

    const shouldStarGemini =
      channel === 'tiktok' &&
      (Boolean(aiResult.shouldStar) ||
        /(?:đổi\s*(?:size|hàng|mẫu).*thành công|đã\s*(?:ghi nhận|tạo|lên)\s*đơn đổi|hỗ trợ đổi miễn phí)/i.test(
          aiResult.reply || ''
        ));

    const safeRes = buildSafeReplyResponse(
      {
        action: 'reply',
        source: 'gemini',
        confidence: aiResult.confidence,
        replyText: aiResult.reply,
        shouldStar: shouldStarGemini,
        conversationId,
        messageHash,
        logEntry: {
          type: settings.mode === 'auto' ? 'auto_reply' : 'copilot_suggest',
          source: `Gemini (${settings.geminiModel})`,
          conversationId,
          customerName,
          customerMessage: lastCustomerMessage,
          replyText: aiResult.reply,
        },
      },
      lastCustomerMessage,
      channel
    );
    const imageUrlsToAttach =
      channel === 'meta'
        ? selectProductImagesForReply({
          syncedProducts,
          productContext,
          orderContext,
          messages,
          lastCustomerMessage,
          replyText: safeRes.replyText,
        })
        : [];
    return imageUrlsToAttach.length > 0 ? { ...safeRes, imageUrlsToAttach } : safeRes;
  } catch (err) {
    return { action: 'error', error: err.message || 'Lỗi gọi Gemini API' };
  }
}
