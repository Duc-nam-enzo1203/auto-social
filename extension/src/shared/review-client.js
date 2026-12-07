/**
 * Client for the Negative Reviews Google Sheet ("Đánh giá" tab, gid=2)
 * via Google Apps Script Web App URL.
 */

const DEFAULT_TIMEOUT_MS = 20000;

function isValidWebAppUrl(url) {
  return typeof url === 'string' && /^https:\/\/script\.google(?:usercontent)?\.com\//.test(url.trim());
}

async function fetchJsonWithTimeout(fetchFn, url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Quá thời gian chờ Sheet Đánh giá (20s).')), timeoutMs);
  try {
    const res = await fetchFn(url, {
      ...options,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Quá thời gian chờ Sheet Đánh giá (20s).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches pending negative review rows from the 3rd Sheet ("Đánh giá").
 * @param {string} webAppUrl
 * @param {{ includeDone?: boolean }} [options]
 * @param {Function} [fetchFn]
 */
export async function listPendingReviews(webAppUrl, options = {}, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, reviews: [], error: 'URL Apps Script Sheet Đánh giá không hợp lệ.' };
  }
  try {
    const sep = url.includes('?') ? '&' : '?';
    const includeDone = options.includeDone ? '&includeDone=true' : '';
    const data = await fetchJsonWithTimeout(fetchFn, `${url}${sep}action=listReviews${includeDone}`, { method: 'GET' });
    if (!data?.ok) {
      return { ok: false, reviews: [], error: data?.error || 'Không đọc được danh sách đánh giá.' };
    }
    return {
      ok: true,
      sheetName: data.sheetName || 'Đánh giá',
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
    };
  } catch (err) {
    return { ok: false, reviews: [], error: String(err?.message || err) };
  }
}

/**
 * Updates column L (Ngày xử lý) & M (Kết quả) on the Reviews Sheet after messaging the customer.
 * @param {string} webAppUrl
 * @param {{ orderId: string, rowNumber?: number, result?: string, note?: string }} payload
 * @param {Function} [fetchFn]
 */
export async function markReviewResultOnSheet(webAppUrl, payload = {}, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, error: 'missing_or_invalid_review_sheet_url' };
  }
  try {
    const data = await fetchJsonWithTimeout(fetchFn, url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'markReviewResult',
        orderId: String(payload.orderId || '').replace(/^#/, '').trim(),
        rowNumber: Number(payload.rowNumber) || 0,
        result: String(payload.result || 'Đã nhắn khách').trim(),
        note: String(payload.note || '').trim(),
      }),
    });
    return {
      ok: Boolean(data?.ok),
      rowNumber: data?.rowNumber,
      result: data?.result,
      error: data?.error,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Builds a polite, policy-compliant outreach message for a negative review row.
 * Uses column K (`suggestedMessage`) if available (stripping `[NHẮN KHÁCH]` prefix),
 * otherwise generates a tailored message from stars, productCode, variant, and content.
 * @param {object} review
 * @param {string} [shopName='Dream Tears']
 * @returns {string}
 */
export function buildReviewOutreachMessage(review = {}, shopName = 'Dream Tears') {
  const rawSuggested = String(review.suggestedMessage || '')
    .replace(/^\[NHẮN KHÁCH\]\s*/i, '')
    .trim();
  if (rawSuggested.length >= 15) {
    return rawSuggested;
  }

  const brand = String(shopName || 'Dream Tears').trim();
  const stars = Number(review.stars) || 0;
  const starText = stars > 0 ? `${stars} sao ` : '';
  const prod = [review.productCode, review.variant].filter(Boolean).join(' - ');
  const prodPart = prod ? ` cho sản phẩm ${prod}` : '';
  const content = String(review.content || '').trim();
  const hasRealContent = content && !/^\(không ghi\)$/i.test(content);

  if (hasRealContent) {
    return `${brand} cảm ơn bạn đã mua hàng ạ. Shop có thấy đánh giá ${starText}của bạn${prodPart} ("${content.slice(0, 80)}"). Shop rất xin lỗi vì trải nghiệm chưa trọn vẹn, bạn nhắn lại giúp shop vấn đề cụ thể để shop hỗ trợ đổi hoặc xử lý ngay cho mình nhé ạ!`;
  }

  return `${brand} cảm ơn bạn đã mua hàng ạ. Shop thấy mình có để lại đánh giá ${starText}${prodPart}, không biết đơn hàng đang gặp vấn đề gì hay có chỗ nào chưa ưng để shop hỗ trợ đổi hoặc xử lý ngay cho bạn ạ?`;
}

/**
 * Parses a raw text block of order IDs (newlines, commas, semicolons, spaces, optional `#` prefix)
 * into a deduplicated array of clean order IDs.
 * @param {string} rawText
 * @returns {string[]}
 */
export function parseManualOrderIds(rawText) {
  const tokens = String(rawText || '')
    .split(/[\s,;]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter((t) => /^[A-Za-z0-9_-]{6,}$/.test(t));
  return [...new Set(tokens)];
}
