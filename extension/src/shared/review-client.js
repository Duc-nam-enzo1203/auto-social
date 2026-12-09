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

function isPendingReviewRow(r) {
  const result = String(r?.result || '').trim();
  const isPendingStatus = !result || /^chưa làm$/i.test(result);
  if (!isPendingStatus) return false;
  const todo = String(r?.todo || '').trim();
  const suggested = String(r?.suggestedMessage || '').trim();
  if (/^\[BÁO CÁO/i.test(suggested) || /^báo cáo gỡ/i.test(todo)) {
    return false;
  }
  return true;
}

/**
 * Fetches pending negative review rows from the 3rd Sheet ("Đánh giá").
 * Filters out already-handled rows (including "Khách không phản hồi", "Đã báo cáo", etc.)
 * and report-only rows ("[BÁO CÁO / PHIẾU CSKH]").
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
    const rawReviews = Array.isArray(data.reviews) ? data.reviews : [];
    const reviews = options.includeDone ? rawReviews : rawReviews.filter(isPendingReviewRow);
    return {
      ok: true,
      sheetName: data.sheetName || 'Đánh giá',
      reviews,
    };
  } catch (err) {
    return { ok: false, reviews: [], error: String(err?.message || err) };
  }
}

/**
 * Fetches review rows whose result is currently "Đã nhắn khách" for 24h follow-up checks.
 * @param {string} webAppUrl
 * @param {Function} [fetchFn]
 */
export async function listMessagedReviews(webAppUrl, fetchFn = fetch) {
  const res = await listPendingReviews(webAppUrl, { includeDone: true }, fetchFn);
  if (!res.ok) return res;
  const reviews = (res.reviews || []).filter((r) => /^đã nhắn khách$/i.test(String(r.result || '').trim()));
  return { ...res, reviews };
}

/**
 * Returns true if processedDate ("DD/MM/YYYY" or "D/M/YYYY") is at least 1 calendar day (> 24h) before `now`.
 * @param {string} processedDateStr
 * @param {Date} [now]
 */
export function isOver24Hours(processedDateStr, now = new Date()) {
  const m = String(processedDateStr || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (!day || !month || !year) return false;
  const processedStart = new Date(year, month - 1, day);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return todayStart.getTime() - processedStart.getTime() >= 86_400_000;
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
  const brand = String(shopName || 'Dream Tears').trim();
  if (rawSuggested.length >= 15) {
    // Soften and vary the opening/closing slightly so outreach messages feel natural and warm
    const openers = [
      'Dạ chào bạn ạ, ',
      'Chào bạn, ',
      `Dạ ${brand} chào bạn ạ! `,
    ];
    const seed = String(review.orderId || rawSuggested)
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const opener = openers[seed % openers.length];
    let body = rawSuggested
      .replace(/^Dream Tears xin lỗi/i, 'bên mình rất xin lỗi')
      .replace(/nhé\. Sau khi/i, 'nhé ạ. Sau khi')
      .replace(/cần nhắc/gi, 'cân nhắc');
    if (!/^(dạ|chào)/i.test(body)) {
      body = `${opener}${body}`;
    }
    return body;
  }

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

/**
 * Uploads a cropped review screenshot (or logs its filename) into column N ("Ghi chú")
 * of the Negative Reviews Google Sheet via Apps Script.
 * @param {string} webAppUrl
 * @param {{ orderId: string, fileName: string, imageBase64?: string, stars?: number }} payload
 * @param {Function} [fetchFn]
 */
export async function uploadReviewScreenshotOnSheet(webAppUrl, payload = {}, fetchFn = fetch) {
  const url = String(webAppUrl || '').trim();
  if (!isValidWebAppUrl(url)) {
    return { ok: false, error: 'missing_or_invalid_review_sheet_url' };
  }
  try {
    const data = await fetchJsonWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'uploadReviewScreenshot',
          orderId: String(payload.orderId || '').replace(/^#/, '').trim(),
          fileName: String(payload.fileName || '').trim(),
          imageBase64: String(payload.imageBase64 || ''),
          stars: Number(payload.stars) || 0,
        }),
      },
      30000
    );
    return {
      ok: Boolean(data?.ok),
      rowNumber: data?.rowNumber,
      noteValue: data?.noteValue || '',
      driveUrl: data?.driveUrl || '',
      error: data?.error,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}
