/**
 * Order Status & Delivery Advisor.
 * Inspects visible TikTok Shop order cards (orderContext) + chat history
 * to answer delivery-speed / status questions accurately.
 */

import { stripDiacritics } from './local-kb.js';

/**
 * Extracts the most recent (first non-cancelled, or first) order status from orderContext text.
 * @param {string} orderContext
 * @returns {string}
 */
export function extractLatestOrderStatus(orderContext = '') {
  if (!orderContext || typeof orderContext !== 'string') return '';
  const lines = orderContext
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const statuses = [];
  for (const line of lines) {
    const m = line.match(/Trạng thái:\s*([^|\n]+)/i);
    if (m) {
      statuses.push(m[1].trim());
      continue;
    }
    if (/^(đang chờ lấy hàng|đang chờ vận chuyển|đang trung chuyển|đang giao hàng|đang giao|đã giao hàng|đã giao|đã hoàn thành|đã hủy|chờ xác nhận)/i.test(line)) {
      statuses.push(line);
    }
  }

  // Prefer the first active (non-cancelled) order status if multiple orders are shown
  const active = statuses.find((s) => !/đã hủy|cancelled/i.test(s));
  return active || statuses[0] || '';
}

/**
 * Parses VN order date ("DD/MM/YYYY" or "DD/MM/YYYY HH:mm:ss") into a Date.
 * @param {string} dateStr
 * @returns {Date | null}
 */
export function parseVnOrderDate(dateStr = '') {
  const m = String(dateStr || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (!day || !month || !year) return null;
  return new Date(year, month - 1, day);
}

/**
 * Returns whole days elapsed since orderDate (order creation date, NOT delivery date).
 * @param {string} dateStr
 * @param {Date} [now]
 * @returns {number | null}
 */
export function daysSinceOrder(dateStr = '', now = new Date()) {
  const dt = parseVnOrderDate(dateStr);
  if (!dt) return null;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const orderStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  return Math.floor((todayStart.getTime() - orderStart.getTime()) / 86_400_000);
}

/**
 * Checks whether an order's "Trả hàng/hoàn tiền" field indicates an active or completed refund/return.
 * @param {string} refundStatus
 * @returns {boolean}
 */
export function hasActiveOrCompletedRefund(refundStatus = '') {
  const norm = stripDiacritics(refundStatus).trim();
  if (!norm) return false;
  if (norm.includes('khong co lich su') || norm.includes('no history')) return false;
  return /(hoan tien|tra hang|hoan hang|yeu cau|dang xu ly|da hoan tat|return|refund)/i.test(norm);
}

/**
 * Parses structured orders from `structuredOrders` array or formatted `orderContext` lines.
 * @param {string} orderContext
 * @param {Array} [structuredOrders]
 */
export function parseOrdersFromContext(orderContext = '', structuredOrders = []) {
  if (Array.isArray(structuredOrders) && structuredOrders.length > 0) {
    return structuredOrders.map((o) => ({
      orderId: String(o.orderId || '').replace(/^#/, '').trim(),
      status: String(o.status || '').trim(),
      orderDate: String(o.orderDate || '').trim(),
      productTitle: String(o.productTitle || '').trim(),
      variant: String(o.variant || '').trim(),
      refundStatus: String(o.refundStatus || '').trim(),
    }));
  }
  if (!orderContext || typeof orderContext !== 'string') return [];
  return orderContext
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const idM = line.match(/#?(\d{8,})/);
      const stM = line.match(/Trạng thái:\s*([^|\n]+)/i);
      const dtM = line.match(/Ngày:\s*([^|\n]+)/i);
      const spM = line.match(/SP:\s*([^|\n]+)/i);
      const varM = line.match(/Phân loại:\s*([^|\n]+)/i);
      const refM = line.match(/Hoàn tiền:\s*([^|\n]+)/i);
      return {
        orderId: idM ? idM[1] : '',
        status: stM ? stM[1].trim() : extractLatestOrderStatus(line),
        orderDate: dtM ? dtM[1].trim() : '',
        productTitle: spM ? spM[1].trim() : '',
        variant: varM ? varM[1].trim() : '',
        refundStatus: refM ? refM[1].trim() : '',
      };
    })
    .filter((o) => o.orderId || o.status || o.productTitle);
}

/**
 * Resolves which order the customer wants to exchange, using Order ID first,
 * then product/color hints (from chat or Vision), and requesting Order ID if ambiguous.
 */
export function resolveTargetOrder({
  orders = [],
  orderContext = '',
  messages = [],
  lastCustomerMessage = '',
  detectedItem = '',
} = {}) {
  const allOrders = parseOrdersFromContext(orderContext, orders);
  const activeOrders = allOrders.filter((o) => !/đã hủy|cancelled/i.test(o.status || ''));
  if (activeOrders.length === 0) {
    return { matched: false, needsOrderId: false, candidates: [] };
  }

  // 1. Explicit Order ID mentioned in customer messages (newest first)
  const customerTexts = [
    lastCustomerMessage,
    ...(Array.isArray(messages)
      ? messages
          .filter((m) => m?.sender === 'customer' || m?.sender === 'shop')
          .map((m) => m.text || '')
          .reverse()
      : []),
  ].filter(Boolean);

  for (const txt of customerTexts) {
    const idMatches = txt.match(/#?\d{8,}/g) || [];
    for (const rawId of idMatches) {
      const clean = rawId.replace(/^#/, '');
      const exact = activeOrders.find((o) => o.orderId === clean);
      if (exact) {
        return { matched: true, order: exact, reason: 'order_id' };
      }
      // Also check if customer typed an Order ID of a cancelled order
      const cancelledMatch = allOrders.find((o) => o.orderId === clean);
      if (cancelledMatch) {
        return { matched: true, order: cancelledMatch, reason: 'order_id_cancelled' };
      }
    }
    // Check 4-6 trailing digits if customer wrote e.g. "đơn đuôi 3726" or "mã 3726"
    const tailMatches = txt.match(/\b\d{4,6}\b/g) || [];
    for (const tail of tailMatches) {
      const hits = activeOrders.filter((o) => o.orderId && o.orderId.endsWith(tail));
      if (hits.length === 1) {
        return { matched: true, order: hits[0], reason: 'order_id_tail' };
      }
    }
  }

  // 2. Single non-cancelled order -> unambiguous
  if (activeOrders.length === 1) {
    return { matched: true, order: activeOrders[0], reason: 'single_order' };
  }

  // 3. Multiple active orders -> try matching by color / product hints from Vision + chat
  const hintNorm = stripDiacritics(
    [
      detectedItem,
      lastCustomerMessage,
      ...(Array.isArray(messages) ? messages.filter((m) => m?.sender === 'customer').map((m) => m.text || '') : []),
    ]
      .filter(Boolean)
      .join(' ')
  );

  const colorTokens = ['den', 'trang', 'be', 'xam', 'ghi', 'nau', 'xanh', 'do', 'hong', 'tieu dam', 'tieu nhat'];
  const typeTokens = [
    ['quan dai', ['quan dai', 'kaki', 'cargo', 'qn']],
    ['quan short', ['quan short', 'short', 'quan dui', 'qg']],
    ['ao phong', ['ao phong', 't-shirt', 'tshirt', 'ao thun', 'ap']],
    ['ao dai tay', ['dai tay', 'long tee', 'lt']],
    ['sweater', ['sweater', 'ao ni', 'nw']],
    ['hoodie', ['hoodie', 'hd']],
  ];

  const mentionedColors = colorTokens.filter((c) => new RegExp(`\\b${c}\\b`).test(hintNorm));
  const mentionedTypes = typeTokens.filter(([, keys]) => keys.some((k) => hintNorm.includes(k)));

  if (mentionedColors.length > 0 || mentionedTypes.length > 0) {
    const scored = activeOrders.map((o) => {
      let score = 0;
      const varNorm = stripDiacritics(o.variant || '');
      const titleNorm = stripDiacritics(`${o.productTitle || ''} ${o.variant || ''}`);
      for (const c of mentionedColors) {
        if (new RegExp(`\\b${c}\\b`).test(varNorm)) score += 3;
      }
      for (const [, keys] of mentionedTypes) {
        if (keys.some((k) => titleNorm.includes(k))) score += 2;
      }
      return { order: o, score };
    });
    scored.sort((a, b) => b.score - a.score);
    if (scored[0].score >= 2 && (scored.length === 1 || scored[0].score > scored[1].score)) {
      return { matched: true, order: scored[0].order, reason: 'item_match' };
    }
  }

  return { matched: false, needsOrderId: true, candidates: activeOrders };
}

/**
 * Extracts structured details (orderId, status, itemSpec, size, color) from orderContext or a resolved order.
 * @param {string} orderContext
 * @param {object} [preferredOrder]
 * @returns {{ orderId: string, status: string, itemSpec: string, size: string, color: string }}
 */
export function extractOrderDetails(orderContext = '', preferredOrder = null) {
  if (preferredOrder && typeof preferredOrder === 'object') {
    const combinedSpec = [preferredOrder.productTitle, preferredOrder.variant].filter(Boolean).join(' | ');
    const sizeMatch = combinedSpec.match(/(?:size|sz|kích cỡ)\s*[:\-]?\s*(s|m|l|xl|2xl|xxl|\d{2})/i)
      || combinedSpec.match(/,\s*(s|m|l|xl|2xl|xxl)\b/i);
    const colorMatch = combinedSpec.match(/(?:màu|color|phân loại)\s*[:\-]?\s*([A-Za-zÀ-ỹ0-9\s]+?)(?:,|;|\||$)/i);
    return {
      orderId: preferredOrder.orderId || '',
      status: preferredOrder.status || '',
      itemSpec: combinedSpec,
      size: sizeMatch ? sizeMatch[1].toUpperCase() : '',
      color: colorMatch ? colorMatch[1].trim() : '',
    };
  }
  if (!orderContext || typeof orderContext !== 'string') {
    return { orderId: '', status: '', itemSpec: '', size: '', color: '' };
  }
  const lines = orderContext
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const activeLine =
    lines.find((l) => !/đã hủy|cancelled/i.test(l)) || lines[0] || '';

  const idMatch = activeLine.match(/#?(\d{8,})/);
  const status = extractLatestOrderStatus(activeLine);
  const spMatch = activeLine.match(/SP:\s*([^|\n]+)/i);
  const itemSpec = spMatch ? spMatch[1].trim() : '';

  const variantSource = `${itemSpec} ${activeLine}`;
  const sizeMatch = variantSource.match(/(?:size|sz|kích cỡ)\s*[:\-]?\s*(s|m|l|xl|2xl|xxl|\d{2})/i)
    || variantSource.match(/,\s*(s|m|l|xl|2xl|xxl)\b/i);
  const colorMatch = variantSource.match(/(?:màu|color|phân loại)\s*[:\-]?\s*([A-Za-zÀ-ỹ0-9\s]+?)(?:,|;|\||$)/i);

  return {
    orderId: idMatch ? idMatch[1] : '',
    status,
    itemSpec,
    size: sizeMatch ? sizeMatch[1].toUpperCase() : '',
    color: colorMatch ? colorMatch[1].trim() : '',
  };
}

/**
 * Checks if the conversation history indicates the customer is asking about a size/item exchange order.
 * @param {Array<{ sender: string, text: string }>} messages
 * @returns {boolean}
 */
export function isExchangeOrderInChat(messages = []) {
  if (!Array.isArray(messages)) return false;
  return messages.some((m) =>
    /(đổi size|đổi hàng|hỗ trợ đổi|đơn hàng mới|tem mác|đổi sang size)/i.test(m?.text || '')
  );
}

/**
 * Checks if the customer is asking for faster delivery or order delivery status.
 * @param {string} text
 * @returns {boolean}
 */
export function isDeliveryQuery(text = '') {
  const norm = stripDiacritics(text);
  if (!norm) return false;
  return /\b(som hon|giao som|giuc giao|ship nhanh|bao lau nhan|bao lau.*nhan|may ngay toi|khi nao nhan|bao gio giao|bao gio nhan|chua toi|chua nhan duoc|don den dau|di den dau|toi dau|tinh trang don|trang thai don|van chuyen den dau|bao gio ve)\b/.test(
    norm
  );
}

/**
 * Advises on delivery timing/status by combining order status + chat context.
 * @param {object} params
 * @param {string} params.lastCustomerMessage
 * @param {Array} params.messages
 * @param {string} params.orderContext
 * @returns {{ matched: boolean, reply?: string, status?: string }}
 */
export function adviseOrderStatus({ lastCustomerMessage = '', messages = [], orderContext = '' }) {
  const normMsg = stripDiacritics(lastCustomerMessage);
  const recentCustomerAskedDelivery =
    Array.isArray(messages) &&
    messages
      .slice(-4)
      .some((m) => m?.sender === 'customer' && isDeliveryQuery(m.text || ''));
  const isExchangeClarification =
    /\b(don doi|don hang doi)\b/.test(normMsg) &&
    (recentCustomerAskedDelivery ||
      /\b(chu k|chu khong|khong phai|k phai|bao gio|khi nao|den dau|chua toi|chua nhan)\b/.test(normMsg));

  const isExchangeRequest =
    /\b(doi size|doi sz|doi thanh size|doi cho em sz|doi mau|doi sang size)\b/.test(normMsg) &&
    !/\b(phi|mat ship|ton phi)\b/.test(normMsg);

  if (!isDeliveryQuery(lastCustomerMessage) && !isExchangeClarification && !isExchangeRequest) {
    return { matched: false };
  }

  const status = extractLatestOrderStatus(orderContext);
  if (!status) {
    if (isExchangeClarification) {
      return {
        matched: true,
        status: 'Đơn đổi',
        reply:
          'Dạ đơn đổi size của mình hiện đang vận chuyển ạ, mình vui lòng đợi đơn vị vận chuyển giao và đổi nhận sản phẩm mới giúp shop nhé ạ!',
      };
    }
    return { matched: false };
  }

  const normStatus = stripDiacritics(status);

  // If customer wants to exchange size/item while order is NOT yet delivered ("Đang chờ vận chuyển / lấy hàng / trung chuyển")
  const isNotYetDelivered =
    normStatus.includes('dang cho lay hang') ||
    normStatus.includes('dang cho van chuyen') ||
    normStatus.includes('dang trung chuyen') ||
    normStatus.includes('dang giao') ||
    normStatus.includes('cho xac nhan');

  if (isExchangeRequest) {
    const customerSaysAlreadyReceived =
      /\b(da nhan|nhan roi+|giao rui+|giao roi+|nhan hang|mac thu|chat qua|rong qua|rong hon|chat hon|hoi ngan)\b/.test(
        normMsg
      );
    if (isNotYetDelivered && !customerSaysAlreadyReceived) {
      return {
        matched: true,
        status: `${status} (Chưa nhận hàng)`,
        reply:
          'Dạ, hiện tại mình chưa nhận được hàng nên shop chưa thể hỗ trợ đổi size hoặc màu ngay được ạ. Mình vui lòng nhận hàng trước, sau đó kiểm tra sản phẩm và nhắn lại shop để được hỗ trợ đổi size theo quy định chính sách, hoặc đặt lại đơn mới khác ạ.',
      };
    }
    return { matched: false };
  }

  // If customer explicitly clarifies they are asking about an exchange order ("đơn đổi chứ k phải đơn mua")
  if (isExchangeClarification || (isExchangeOrderInChat(messages) && normStatus.includes('da giao'))) {
    return {
      matched: true,
      status: `${status} (Đơn đổi)`,
      reply:
        'Dạ đơn đổi size của mình hiện đang vận chuyển ạ, mình vui lòng đợi shipper giao và đổi nhận sản phẩm mới giúp shop nhé ạ!',
    };
  }

  // Case 1: Đang chờ lấy hàng / Đang chờ vận chuyển / Đang trung chuyển / Đang giao
  if (isNotYetDelivered) {
    return {
      matched: true,
      status,
      reply:
        'Nếu mình muốn biết chính xác hơn khoảng thời gian nhận hàng, mình có thể vào chi tiết đơn hàng và xem tại mục “Dự kiến giao hàng”. Tại đây sẽ hiển thị thời gian giao hàng dự kiến để mình chủ động sắp xếp nhận hàng ạ.',
    };
  }

  // Case 2: Đã giao hàng / Đã giao / Đã hoàn thành
  if (
    normStatus.includes('da giao') ||
    normStatus.includes('da hoan thanh')
  ) {
    if (isExchangeOrderInChat(messages)) {
      return {
        matched: true,
        status: `${status} (Đơn đổi)`,
        reply:
          'Dạ đơn đổi size của mình hiện đang vận chuyển ạ, mình vui lòng đợi đơn vị vận chuyển giao và đổi nhận sản phẩm mới giúp shop nhé ạ!',
      };
    }
    return {
      matched: true,
      status,
      reply:
        'Dạ hệ thống hiển thị đơn hàng trên sàn của mình đang ở trạng thái đã giao hàng rồi ạ. Mình kiểm tra lại giúp shop xem có người thân nhận hộ hoặc thông báo giao hàng trên app chưa nhé, nếu vẫn chưa thấy mình nhắn lại để nhân viên shop kiểm tra ngay ạ!',
    };
  }

  // Case 3: Đã hủy
  if (normStatus.includes('da huy')) {
    return {
      matched: true,
      status,
      reply:
        'Dạ đơn hàng này trên hệ thống đang ở trạng thái Đã hủy ạ. Nếu mình vẫn muốn mua sản phẩm, mình vui lòng đặt lại đơn mới giúp shop nhé ạ!',
    };
  }

  return { matched: false };
}
