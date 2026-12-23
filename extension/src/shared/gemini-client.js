/**
 * Google Gemini REST API client (v1beta generateContent).
 */

import { summarizeStyleProfile } from './style-learner.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const FALLBACK_MODELS = ['gemini-3.8-flash-lite', 'gemini-3.8-flash'];

/**
 * Fetches available Gemini models that support generateContent for the given API key.
 * @param {string} apiKey
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Array<{ id: string, label: string }>>}
 */
export async function listGeminiModels(apiKey, fetchImpl = fetch) {
  if (!apiKey || !apiKey.trim()) return [];
  try {
    const opts = {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey.trim() },
    };
    if (typeof AbortSignal?.timeout === 'function') {
      opts.signal = AbortSignal.timeout(10000);
    }
    const res = await fetchImpl(GEMINI_API_BASE, opts);
    if (!res.ok) return [];
    const data = await res.json();
    const raw = Array.isArray(data?.models) ? data.models : [];
    const usable = raw
      .filter(
        (m) =>
          typeof m?.name === 'string' &&
          m.name.includes('gemini') &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          !/embedding|imagen|veo|tts|robotics|computer-use/i.test(m.name)
      )
      .map((m) => {
        const id = m.name.replace(/^models\//, '');
        return { id, label: m.displayName ? `${m.displayName} (${id})` : id };
      });

    // Prefer flash models (non-lite first, then lite, then pro), newer versions first
    usable.sort((a, b) => {
      const score = (id) => {
        let s = 0;
        if (id.includes('flash') && !id.includes('lite')) s += 30;
        else if (id.includes('flash-lite')) s += 20;
        else if (id.includes('pro')) s += 10;
        if (id.includes('latest')) s += 5;
        return s;
      };
      return score(b.id) - score(a.id) || b.id.localeCompare(a.id);
    });
    return usable;
  } catch {
    return [];
  }
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postWithRetry(
  url,
  options,
  { fetchImpl = fetch, sleepImpl = defaultSleep, retries = 2, timeoutMs = 15000 } = {}
) {
  let lastResponse = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const opts =
      options.signal || typeof AbortSignal?.timeout !== 'function'
        ? options
        : { ...options, signal: AbortSignal.timeout(timeoutMs) };
    try {
      lastResponse = await fetchImpl(url, opts);
      if (lastResponse.ok) return lastResponse;
      if ((lastResponse.status === 503 || lastResponse.status === 429) && attempt < retries) {
        await sleepImpl(900 * (attempt + 1));
        continue;
      }
      return lastResponse;
    } catch (err) {
      const isTimeout =
        err?.name === 'TimeoutError' ||
        err?.name === 'AbortError' ||
        /timed out|timeout|aborted/i.test(String(err?.message || err || ''));
      if (attempt < retries) {
        await sleepImpl(700 * (attempt + 1));
        continue;
      }
      return {
        ok: false,
        status: isTimeout ? 408 : 0,
        isTimeout,
        text: async () =>
          isTimeout
            ? 'Quá thời gian chờ phản hồi từ máy chủ Google Gemini (có thể do mạng chậm hoặc model đang quá tải).'
            : err?.message || 'Lỗi kết nối mạng tới Gemini API',
      };
    }
  }
  return lastResponse;
}

let geminiKeyCursor = 0;

/**
 * Parse one or more Gemini API keys from a string (newline/comma/semicolon-separated) or array.
 * @param {string|string[]} raw
 * @returns {string[]}
 */
export function parseGeminiApiKeys(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((k) => String(k || '').trim()).filter(Boolean))];
  }
  return [
    ...new Set(
      String(raw || '')
        .split(/[\r\n,;]+/)
        .map((k) => k.trim())
        .filter(Boolean)
    ),
  ];
}

async function postWithModelFallback(
  model,
  requestOpts,
  { apiKey = '', fetchImpl, sleepImpl, timeoutMs = 15000 }
) {
  const keys = parseGeminiApiKeys(apiKey);
  const keyList = keys.length > 0 ? keys : [''];
  const startIdx = keyList.length > 1 ? geminiKeyCursor++ % keyList.length : 0;
  const candidates = [model, ...FALLBACK_MODELS.filter((m) => m !== model)];

  let response = null;
  let usedModel = model;
  let availableModels = [];

  for (let k = 0; k < keyList.length; k++) {
    const currentKey = keyList[(startIdx + k) % keyList.length];
    const keyOpts = currentKey
      ? {
        ...requestOpts,
        headers: {
          ...(requestOpts?.headers || {}),
          'x-goog-api-key': currentKey,
        },
      }
      : requestOpts;

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(candidate)}:generateContent`;
      response = await postWithRetry(url, keyOpts, {
        fetchImpl,
        sleepImpl,
        retries: i === 0 ? 2 : 1,
        timeoutMs,
      });
      usedModel = candidate;
      if (response.ok) {
        return { response, usedModel, availableModels };
      }
      if (![408, 503, 429, 404].includes(response.status)) {
        break;
      }
    }

    // If hardcoded model IDs returned 404/503/408/429, discover real models supported by this API key
    if (currentKey && [404, 503, 408, 429].includes(response?.status)) {
      availableModels = await listGeminiModels(currentKey, fetchImpl);
      for (const m of availableModels) {
        if (candidates.includes(m.id)) continue;
        const url = `${GEMINI_API_BASE}/${encodeURIComponent(m.id)}:generateContent`;
        response = await postWithRetry(url, keyOpts, {
          fetchImpl,
          sleepImpl,
          retries: 0,
          timeoutMs,
        });
        usedModel = m.id;
        if (response.ok) {
          return { response, usedModel, availableModels };
        }
        if (![408, 503, 429, 404].includes(response.status)) {
          break;
        }
      }
    }

    // If we have more keys and this key hit quota/rate-limit/auth/model error, failover to next key
    if (k < keyList.length - 1 && [429, 503, 403, 400, 408, 404].includes(response?.status)) {
      continue;
    }
    break;
  }

  return { response, usedModel, availableModels };
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    shouldHandoff: {
      type: 'BOOLEAN',
      description:
        'True nếu khách khiếu nại, đòi hoàn tiền/trả hàng, tức giận, hoặc bạn không đủ thông tin để trả lời chắc chắn.',
    },
    shouldStar: {
      type: 'BOOLEAN',
      description:
        'True nếu câu trả lời vừa xác nhận chốt đổi size / đổi hàng / hỗ trợ đổi hàng lỗi miễn phí thành công cho khách.',
    },
    handoffReason: {
      type: 'STRING',
      description: 'Lý do ngắn gọn bằng tiếng Việt nếu shouldHandoff = true, ngược lại để chuỗi rỗng.',
    },
    confidence: {
      type: 'STRING',
      enum: ['high', 'medium', 'low'],
      description: 'Mức độ tự tin của câu trả lời.',
    },
    reply: {
      type: 'STRING',
      description: 'Câu trả lời tiếng Việt lịch sự, ngắn gọn dành cho khách hàng (để trống nếu shouldHandoff = true).',
    },
  },
  required: ['shouldHandoff', 'handoffReason', 'confidence', 'reply'],
};

/**
 * Builds the system instruction for Gemini from Shop settings.
 * @param {object} settings
 * @returns {string}
 */
export function buildSystemInstruction(settings, learnedExamples = [], kbChunks = []) {
  const parts = [
    `Tên Shop: ${settings.shopName || 'Shop'}`,
    '',
    '=== HƯỚNG DẪN VAI TRÒ & GIỌNG ĐIỆU ===',
    settings.shopPrompt || '',
    '',
    '=== NGUYÊN TẮC VIẾT TỰ NHIÊN NHƯ NGƯỜI THẬT (HUMANIZER — CHỐNG VĂN MẪU BOT) ===',
    '- Trả lời thẳng vào đúng câu hỏi của khách ngay câu đầu tiên; KHÔNG mở đầu máy móc kiểu "Dạ shop chào bạn nhé! Cảm ơn bạn đã liên hệ..." hay "Shop rất tiếc về sự bất tiện này...".',
    '- Câu ngắn gọn, tự nhiên như nhân viên đang chat thật (1–3 câu vừa đủ ý); KHÔNG viết dài dòng, KHÔNG lặp lại nguyên văn câu khách vừa nói.',
    '- TUYỆT ĐỐI KHÔNG dùng câu kết sáo rỗng kiểu bot ("Cảm ơn bạn đã thông cảm và đồng hành cùng shop ạ!", "Nếu cần hỗ trợ thêm thông tin gì, bạn cứ nhắn lại cho shop tại đây nhé!").',
    '- KHÔNG dùng cấu trúc đối lập kiểu AI ("không chỉ X mà còn Y"), KHÔNG dùng từ cứng nhắc/hành chính ("quý khách", "thực hiện thao tác", "sản phẩm hiện tại của bạn"). Xưng hô gần gũi: "mình / bạn / shop / nha / ạ".',
  ];

  const activeChannel = settings?.channel === 'meta' ? 'meta' : 'tiktok';
  if (activeChannel === 'tiktok' && settings?.tiktokPrompt && settings.tiktokPrompt.trim()) {
    parts.push('', '=== NGỮ CẢNH RIÊNG KÊNH TIKTOK SHOP (BẮT BUỘC TUÂN THỦ) ===', settings.tiktokPrompt.trim());
  } else if (activeChannel === 'meta' && settings?.metaPrompt && settings.metaPrompt.trim()) {
    parts.push('', '=== NGỮ CẢNH RIÊNG KÊNH FANPAGE META (BẮT BUỘC TUÂN THỦ) ===', settings.metaPrompt.trim());
  }

  if (settings.shopFaq && settings.shopFaq.trim()) {
    parts.push('', '=== THÔNG TIN & FAQ CỦA SHOP ===', settings.shopFaq.trim());
  }

  if (Array.isArray(kbChunks) && kbChunks.length > 0) {
    parts.push('', '=== TÀI LIỆU KIẾN THỨC CỦA SHOP (PHẢI TUÂN THỦ) ===');
    for (const chunk of kbChunks.slice(0, 20)) {
      if (chunk?.title && chunk?.answer) {
        parts.push(`- ${chunk.title}: ${chunk.answer}`);
      }
    }
  }

  if (Array.isArray(learnedExamples) && learnedExamples.length > 0) {
    const profile = summarizeStyleProfile(learnedExamples);
    if (profile) {
      parts.push('', '=== PHONG CÁCH TRẢ LỜI ĐÃ HỌC TỪ SHOP (BẮT CHƯỚC GIỌNG ĐIỆU NÀY) ===');
      parts.push(`Đặc trưng giọng điệu của chủ shop: ${profile}.`);
    }
  }

  const isWhiteLabel = settings?.useBuiltinSizeAdvisor === false || settings?.useBuiltinExchangeFlow === false;

  if (isWhiteLabel) {
    parts.push(
      '',
      '=== CÂY QUYẾT ĐỊNH NGHIỆP VỤ (CHẾ ĐỘ ĐA NGÀNH THEO TÀI LIỆU SHOP) ===',
      '1. TƯ VẤN SẢN PHẨM & THÔNG SỐ:',
      '   - CHỈ dùng đúng sản phẩm trong mục [SẢN PHẨM KHÁCH ĐANG HỎI / XEM] và tài liệu/bảng thông số do Shop cung cấp (KHÔNG tự bịa phân loại hoặc thông số không có trong tài liệu).',
      '2. CHÍNH SÁCH ĐỔI TRẢ / BẢO HÀNH / HẬU MÃI:',
      '   - Tuân thủ chính xác quy trình, điều kiện, số ngày và phí (nếu có) được ghi trong phần Hướng dẫn & Tài liệu của Shop ở trên.',
      '   - Nếu khách đã gửi ảnh/video ở lượt trước ([Khách ĐÃ gửi hình ảnh...]): TUYỆT ĐỐI KHÔNG xin lại ảnh.',
      '3. ĐỐI CHIẾU ĐƠN HÀNG:',
      '   - Nếu khách nhớ nhầm phân loại/size/mẫu đã đặt, đối chiếu trực tiếp với [THÔNG TIN ĐƠN HÀNG HIỂN THỊ] để xác nhận nhẹ nhàng cho khách.'
    );
  } else {
    parts.push(
      '',
      '=== CÂY QUYẾT ĐỊNH NGHIỆP VỤ (BẮT BUỘC TUÂN THỦ) ===',
      '1. TƯ VẤN SIZE & SẢN PHẨM:',
      '   - CHỈ dùng đúng sản phẩm trong mục [SẢN PHẨM KHÁCH ĐANG HỎI / XEM] (ưu tiên sản phẩm gắn thẻ trong chat, KHÔNG nhầm sang sản phẩm khác trong kho).',
      '   - CHỈ tư vấn đúng các size có trong bảng size (KHÔNG tự bịa size không tồn tại như 2XL nếu bảng chỉ tới XL). Nếu khách >85kg: từ chối khéo vì size XL tối đa 85kg.',
      '2. ĐỔI SIZE THEO NHU CẦU (KHÁCH MẶC RỘNG/CHẬT):',
      '   - Điều kiện: trong 15 ngày từ ngày nhận, còn nguyên tem mác, chưa giặt tẩy/sử dụng, và có thu phí vận chuyển (20.000đ).',
      '   - Nếu khách đã gửi ảnh trong lịch sử ([Khách ĐÃ gửi hình ảnh...]): TUYỆT ĐỐI KHÔNG xin lại ảnh. Nếu chưa có size mới -> hỏi khách muốn đổi sang size nào. Nếu đã chốt đổi 1-1 -> dặn khách đợi đơn mới giao đổi 1-1 với đơn vị vận chuyển, KHÔNG hướng dẫn hoàn hàng trên app.',
      '3. HÀNG LỖI / RÁCH / GỬI NHẦM MẪU:',
      '   - Xin lỗi khách, hỗ trợ đổi miễn phí 100% (KHÔNG thu phí vận chuyển).',
      '   - Nếu khách hỏi nhiều ý cùng lúc (ví dụ: vừa báo rách/lỗi, vừa hỏi đổi size hoặc hỏi có phải hoàn không): TRẢ LỜI ĐẦY ĐỦ TẤT CẢ CÁC Ý trong 1 tin nhắn (xin ảnh/video lỗi nếu chưa gửi, xác nhận hỗ trợ đổi miễn phí 1-1 và có thể đổi kèm size nếu còn hàng, không bắt khách tự hoàn nếu khách muốn đổi).',
      '4. KHÁCH NHẦM SIZE/MẪU ĐÃ ĐẶT (VD: "mua size M mà gửi S"):',
      '   - Đối chiếu trực tiếp với [THÔNG TIN ĐƠN HÀNG HIỂN THỊ] (size/màu ghi trên đơn). Nếu đơn ghi size S, nhẹ nhàng xác nhận lại cho khách là trên đơn hệ thống ghi size S; nếu khách mặc chật muốn đổi sang size M thì hỗ trợ đổi size theo chính sách.'
    );
  }

  parts.push(
    '',
    '=== QUY TẮC BẮT BUỘC ===',
    '- Luôn trả về JSON đúng schema yêu cầu.',
    '- CHỈ phân tích và trả lời dựa trên lịch sử hội thoại, sản phẩm và đơn hàng CỦA KHÁCH HÀNG HIỆN TẠI, tuyệt đối không suy đoán hay trộn lẫn thông tin từ khách khác.',
    '- TUYỆT ĐỐI tuân thủ chính sách trong Tài liệu & FAQ ở trên; chỉ trả lời dựa trên dữ liệu đã cung cấp, không tự bịa chính sách hay giá khuyến mãi.',
    '- Nếu có hình ảnh khách hàng gửi kèm, hãy quan sát kỹ ảnh (ví dụ: kiểm tra sản phẩm còn tem mác hay không, vị trí rách/lỗi, hoặc ảnh kênh KOC) để trả lời chính xác.',
    '- Khi khách hỏi về thời gian giao hàng / cần giao sớm hơn: kiểm tra phần THÔNG TIN ĐƠN HÀNG HIỂN THỊ:',
    '  + Nếu trạng thái là "Đang chờ lấy hàng" hoặc "Đang trung chuyển": hướng dẫn khách vào chi tiết đơn hàng xem mục "Dự kiến giao hàng".',
    '  + Nếu trạng thái là "Đã giao hàng" / "Đã giao": kiểm tra lịch sử chat xem khách đang hỏi đơn trên sàn hay đơn đổi (đổi size/hàng); nếu là đơn đổi thì mặc định trả lời đơn đổi hiện đang vận chuyển.',
    '- TUYỆT ĐỐI KHÔNG dùng các từ bị TikTok Shop quét vi phạm chính sách trong câu trả lời: "điện thoại", "số điện thoại", "sđt", "địa chỉ", "liên hệ", "shipper", "zalo", "facebook", "chuyển khoản", "số tài khoản", email hay link ngoài. Thay "shipper" bằng "đơn vị vận chuyển", thay "liên hệ" bằng "nhắn lại cho shop tại đây".',
    '- Về tình trạng CÒN / HẾT HÀNG: MẶC ĐỊNH sản phẩm luôn CÒN SẴN HÀNG (KHÔNG dựa vào số lượng tồn kho nội bộ để báo hết hàng, trừ khi tài liệu ghi rõ mẫu đó đã ngừng bán). Nếu khách hỏi còn hàng/size/màu không trên TikTok, trả lời mặc định là còn sẵn hàng và hướng dẫn chọn phân loại hiển thị sáng trên giỏ hàng.',
    '- Nếu khách hỏi xin SĐT, địa chỉ, Zalo hoặc mua ngoài sàn: từ chối lịch sự và hướng dẫn trao đổi/đặt hàng ngay trên TikTok Shop.',
    '- Nếu không chắc chắn về giá, đơn >15 ngày cần kiểm tra ngày giao thực tế, hoặc khách khiếu nại nặng/đòi hoàn tiền bắt buộc gặp người thật: đặt shouldHandoff = true.',
    '- Không sử dụng markdown phức tạp (không dùng **bold**, # heading) vì khung chat TikTok hiển thị văn bản thuần.'
  );

  return parts.join('\n');
}

/**
 * Masks sensitive customer PII (phone numbers, emails, long IDs) before sending to external AI.
 * @param {string} text
 * @returns {string}
 */
export function maskSensitivePii(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/(?:\+84|0)(?:3|5|7|8|9)\d{8}\b/g, '[SĐT]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]')
    .replace(/\b\d{12}\b/g, '[CCCD]')
    .replace(/(?:địa chỉ\s*[:\-]\s*[^\n]+)/gi, 'Địa chỉ: [ĐÃ ẨN]')
    .replace(/\b(?:số\s+\d+[a-zA-Z0-9\/]*\s+(?:đường|phố|ngõ|hẻm)[^,\n]*|(?:phường|p\.|xã|quận|q\.|huyện|thị xã)\s+[A-ZÀ-Ỹa-zà-ỹ0-9\s]+)/gi, '[ĐỊA CHỈ]');
}

/**
 * Builds user prompt combining product/order context and conversation history.
 * @param {object} context
 * @returns {string}
 */
export function buildConversationPrompt({
  customerName = 'Khách hàng',
  messages = [],
  productContext = '',
  orderContext = '',
}) {
  const sections = [`Khách hàng: ${customerName === 'Khách hàng' ? 'Khách hàng' : 'Khách'}`];

  if (productContext && productContext.trim()) {
    const [taggedProduct, catalogPart] = productContext.trim().split('=== KHO SẢN PHẨM');
    if (taggedProduct && taggedProduct.trim()) {
      sections.push('', '=== SẢN PHẨM KHÁCH ĐANG HỎI / XEM (ƯU TIÊN SỐ 1) ===', maskSensitivePii(taggedProduct.trim()));
    }
    if (catalogPart && catalogPart.trim()) {
      sections.push('', '=== KHO SẢN PHẨM THAM KHẢO (CHỈ DÙNG KHI CHƯA RÕ SẢN PHẨM) ===', maskSensitivePii(`=== KHO SẢN PHẨM${catalogPart}`));
    }
  }

  if (orderContext && orderContext.trim()) {
    sections.push(
      '',
      '=== THÔNG TIN ĐƠN HÀNG HIỂN THỊ (ĐỐI CHIẾU MÃ ĐƠN / SIZE / MÀU / TRẠNG THÁI) ===',
      maskSensitivePii(orderContext.trim())
    );
  }

  sections.push('', '=== LỊCH SỬ HỘI THOẠI GẦN ĐÂY ===');
  const hasCustomerMedia = messages.some((m) => m?.sender === 'customer' && Boolean(m.hasMedia));
  if (hasCustomerMedia) {
    sections.push('[Lưu ý trạng thái: Khách ĐÃ gửi hình ảnh trong hội thoại này, KHÔNG yêu cầu khách gửi lại ảnh sản phẩm/tem mác.]');
  }
  const realMessages = messages.filter((m) => m?.sender !== 'tiktok_bot');
  const recent = realMessages.slice(-35);
  for (const msg of recent) {
    const roleLabel = msg.sender === 'shop' ? 'Shop' : 'Khách';
    const rawText = msg.text ? maskSensitivePii(msg.text) : '';
    const line = msg.hasMedia
      ? rawText
        ? `[Đã gửi ảnh/media] ${rawText}`
        : '[Đính kèm ảnh/media]'
      : rawText || '[Đính kèm ảnh/media]';
    sections.push(`${roleLabel}: ${line}`);
  }

  sections.push(
    '',
    'Hãy phân tích tin nhắn cuối cùng của Khách và tạo câu trả lời phù hợp nhất (hoặc yêu cầu chuyển nhân viên nếu cần).'
  );

  return sections.join('\n');
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Fetches an image URL and converts it into a Gemini inlineData part (max 2MB, 5s timeout).
 * Returns null gracefully on CORS/network failures.
 */
export async function fetchImageAsInlineData(url, fetchImpl = fetch) {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  try {
    const opts = typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(2000) } : {};
    const res = await fetchImpl(url, opts);
    if (!res.ok) return null;
    const contentType = (res.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim();
    if (!contentType.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0 || buf.byteLength > 2 * 1024 * 1024) return null;
    return {
      inlineData: {
        mimeType: contentType,
        data: uint8ToBase64(new Uint8Array(buf)),
      },
    };
  } catch {
    return null;
  }
}

/**
 * Calls Google Gemini generateContent REST API.
 * @param {object} params
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {object} params.settings
 * @param {object} params.conversation
 * @param {typeof fetch} [params.fetchImpl]
 * @returns {Promise<{ shouldHandoff: boolean, handoffReason: string, confidence: string, reply: string }>}
 */
export async function generateGeminiReply({
  apiKey,
  model = 'gemini-3.8-flash',
  settings,
  conversation,
  learnedExamples = [],
  kbChunks = [],
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Chưa cấu hình Gemini API Key.');
  }

  const userParts = [{ text: buildConversationPrompt(conversation) }];
  const imageUrls = Array.isArray(conversation?.imageUrls) ? conversation.imageUrls.slice(-2) : [];
  if (imageUrls.length > 0 && typeof btoa === 'function') {
    const imageParts = await Promise.all(
      imageUrls.map((u) => fetchImageAsInlineData(u, fetchImpl))
    );
    for (const part of imageParts) {
      if (part) userParts.push(part);
    }
  }

  const body = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(settings, learnedExamples, kbChunks) }],
    },
    contents: [
      {
        role: 'user',
        parts: userParts,
      },
    ],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  };

  const requestOpts = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey.trim(),
    },
    body: JSON.stringify(body),
  };

  const { response } = await postWithModelFallback(model, requestOpts, {
    apiKey: apiKey.trim(),
    fetchImpl,
    sleepImpl,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API lỗi (${response.status}): ${errText.slice(0, 220)}`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini không trả về nội dung (có thể bị bộ lọc an toàn chặn).');
  }

  const cleanedJson = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleanedJson);
  } catch {
    throw new Error(`Không parse được JSON từ Gemini: ${rawText.slice(0, 120)}`);
  }

  return {
    shouldHandoff: Boolean(parsed.shouldHandoff),
    shouldStar: Boolean(parsed.shouldStar),
    handoffReason: String(parsed.handoffReason || ''),
    confidence: String(parsed.confidence || 'medium'),
    reply: String(parsed.reply || '').trim(),
  };
}

/**
 * Uses Gemini Vision to check if customer-submitted exchange photos clearly show an intact product tag/label.
 * @returns {Promise<{ hasTag: 'yes' | 'no' | 'unclear' | 'skipped', reason: string }>}
 */
export async function verifyTagPhotoWithGemini({
  apiKey,
  model = 'gemini-3.8-flash',
  imageUrls = [],
  fetchImpl = fetch,
}) {
  if (!apiKey || !Array.isArray(imageUrls) || imageUrls.length === 0 || typeof btoa !== 'function') {
    return { hasTag: 'skipped', reason: 'missing_api_key_or_images' };
  }

  const imageParts = (
    await Promise.all(imageUrls.slice(-2).map((u) => fetchImageAsInlineData(u, fetchImpl)))
  ).filter(Boolean);

  if (imageParts.length === 0) {
    return { hasTag: 'skipped', reason: 'unable_to_fetch_images' };
  }

  const promptText = [
    'Bạn là nhân viên kiểm tra điều kiện đổi hàng của shop thời trang Dream Tears.',
    'Hãy quan sát kỹ hình ảnh khách hàng gửi và trả lời:',
    '1. Sản phẩm trong ảnh có nhìn thấy rõ TEM MÁC / TAG GIẤY TREO hoặc TEM VẢI CỔ ÁO / SƯỜN ÁO còn nguyên vẹn gắn trên sản phẩm hay không?',
    '- Trả về "yes" nếu thấy rõ tag giấy treo hoặc tem vải/nhãn mác gắn trên áo/quần.',
    '- Trả về "no" nếu ảnh chỉ chụp mặt áo/quần gấp lại không thấy tem mác, ảnh màn hình đơn hàng, hoặc không có tem mác.',
    '- Trả về "unclear" nếu ảnh quá mờ, tối, chụp quá xa không thể xác định được có tem mác hay không.',
    '2. Mô tả ngắn gọn loại sản phẩm và màu sắc nhìn thấy trong ảnh (ví dụ: "quần dài màu đen", "quần màu be", "áo phông màu trắng", hoặc "" nếu là ảnh màn hình/không rõ).',
    'Chỉ trả về JSON hợp lệ theo schema: {"hasTag":"yes|no|unclear","detectedItem":"mô tả ngắn sản phẩm + màu","reason":"mô tả ngắn gọn bằng tiếng Việt"}',
  ].join('\n');

  const body = {
    contents: [{ role: 'user', parts: [{ text: promptText }, ...imageParts] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  try {
    const response = await callGeminiWithFallback({
      apiKey: apiKey.trim(),
      model,
      body,
      fetchImpl,
    });
    if (!response.ok) {
      return { hasTag: 'skipped', reason: `http_${response.status}` };
    }
    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    const hasTag = ['yes', 'no', 'unclear'].includes(parsed.hasTag) ? parsed.hasTag : 'unclear';
    return { hasTag, reason: String(parsed.reason || '') };
  } catch {
    return { hasTag: 'skipped', reason: 'vision_check_failed' };
  }
}

/**
 * Tests the Gemini API key and model with a tiny request.
 * @param {string} apiKey
 * @param {string} model
 * @param {typeof fetch} [fetchImpl]
 */
export async function testGeminiConnection(
  apiKey,
  model = 'gemini-3.8-flash',
  fetchImpl = fetch,
  sleepImpl = defaultSleep
) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Vui lòng nhập Gemini API Key.');
  }

  const requestOpts = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey.trim(),
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Trả lời ngắn: OK' }] }],
      generationConfig: { maxOutputTokens: 16 },
    }),
  };

  const { response, usedModel, availableModels } = await postWithModelFallback(model, requestOpts, {
    apiKey: apiKey.trim(),
    fetchImpl,
    sleepImpl,
    timeoutMs: 10000,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Kết nối thất bại (${response.status}): ${errText.slice(0, 200)}`);
  }

  const finalModels =
    availableModels.length > 0 ? availableModels : await listGeminiModels(apiKey.trim(), fetchImpl);

  return { ok: true, model: usedModel, availableModels: finalModels };
}

const EXCHANGE_EXTRACT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    platformOrderId: {
      type: 'STRING',
      description: 'Mã đơn hàng TikTok cần đổi (chỉ gồm chữ số, để rỗng nếu không xác định được).',
    },
    targetSize: {
      type: 'STRING',
      description: 'Size MỚI khách muốn đổi sang (S, M, L, XL, 2XL hoặc chuỗi rỗng nếu không đổi size). KHÔNG lấy size cũ khách đang phàn nàn.',
    },
    targetColor: {
      type: 'STRING',
      description: 'Màu MỚI khách muốn đổi sang (ví dụ: Đen, Kem, Trắng) hoặc chuỗi rỗng nếu giữ nguyên màu.',
    },
    targetItemHint: {
      type: 'STRING',
      description: 'Món hàng cụ thể trong đơn có nhiều sản phẩm mà khách muốn đổi (ví dụ: "áo trắng", "áo đen", "quần", hoặc "tất cả"; để rỗng nếu đơn chỉ có 1 món).',
    },
    exchangeType: {
      type: 'STRING',
      enum: ['normal', 'shop_fault', 'missing_item'],
      description: 'missing_item nếu khách báo giao thiếu hàng/thiếu món/gửi bù; shop_fault nếu hàng bị lỗi/rách/bung chỉ/bẩn/gửi nhầm mẫu/sai màu; normal nếu đổi size/màu theo nhu cầu.',
    },
    note: {
      type: 'STRING',
      description: 'Tóm tắt ngắn gọn yêu cầu đổi hàng bằng tiếng Việt (tối đa 80 ký tự).',
    },
  },
  required: ['platformOrderId', 'targetSize', 'targetColor', 'targetItemHint', 'exchangeType', 'note'],
};

/**
 * Uses Gemini AI to extract structured exchange details from a conversation + visible order context.
 */
export async function extractExchangeWithGemini({
  apiKey,
  model = 'gemini-3.8-flash',
  conversation = {},
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
}) {
  if (!apiKey || !apiKey.trim()) return null;

  const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
  const realMessages = messages.filter((m) => m?.sender !== 'tiktok_bot').slice(-25);
  const chatLines = realMessages.map((m) => {
    const role = m.sender === 'shop' ? 'Shop' : 'Khách';
    const txt = m.text ? maskSensitivePii(m.text) : '';
    return `${role}: ${m.hasMedia ? `[Ảnh/Media] ${txt}`.trim() : txt}`;
  });

  const promptText = [
    'Bạn là trợ lý trích xuất thông tin lên đơn đổi hàng từ hội thoại CSKH.',
    'Hãy đọc kỹ lịch sử chat và thẻ đơn hàng để trả về đúng JSON:',
    '- CHÚ Ý PHÂN BIỆT SIZE CŨ VÀ SIZE MỚI: Nếu khách nói "đổi cho mình size M, trên áo đang là size S rồi" thì targetSize là "M" (KHÔNG phải "S").',
    '- Nếu khách báo giao thiếu hàng, thiếu món, thiếu áo/quần trong combo -> exchangeType = "missing_item". Nếu hàng lỗi, rách, sai màu, gửi nhầm mẫu -> exchangeType = "shop_fault". Nếu khách mặc chật/rộng muốn đổi theo nhu cầu -> exchangeType = "normal".',
    '- Nếu khách đổi sang màu khác hoặc giữ đúng màu đã đặt trên đơn vì bị giao nhầm -> ghi màu đúng khách cần nhận vào targetColor.',
    '',
    conversation.orderContext ? `=== THÔNG TIN ĐƠN HÀNG HIỂN THỊ ===\n${maskSensitivePii(conversation.orderContext)}` : '',
    '',
    '=== LỊCH SỬ HỘI THOẠI ===',
    ...chatLines,
  ]
    .filter(Boolean)
    .join('\n');

  const requestOpts = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey.trim(),
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 512,
        responseMimeType: 'application/json',
        responseSchema: EXCHANGE_EXTRACT_SCHEMA,
      },
    }),
  };

  try {
    const { response } = await postWithModelFallback(model, requestOpts, {
      apiKey: apiKey.trim(),
      fetchImpl,
      sleepImpl,
      timeoutMs: 12000,
    });
    if (!response.ok) return null;
    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    const rawSize = String(parsed.targetSize || '').trim().toUpperCase();
    const targetSize = /^(S|M|L|XL|2XL|XXL)$/.test(rawSize) ? rawSize : '';
    const orderIdDigits = String(parsed.platformOrderId || '').replace(/\D/g, '');
    return {
      platformOrderId: orderIdDigits.length >= 10 ? orderIdDigits : '',
      targetSize,
      targetColor: String(parsed.targetColor || '').trim(),
      targetItemHint: String(parsed.targetItemHint || '').trim(),
      exchangeType:
        parsed.exchangeType === 'missing_item'
          ? 'missing_item'
          : parsed.exchangeType === 'shop_fault'
            ? 'shop_fault'
            : 'normal',
      note: String(parsed.note || '').trim(),
    };
  } catch {
    return null;
  }
}
