/**
 * J&T Express Order Tracking Advisor (Pure Logic).
 * Normalizes J&T order lookup results into customer-safe replies or Fail-Safe Human Handoffs.
 */

import { stripDiacritics } from './local-kb.js';

/**
 * Translates raw J&T status text into clear Vietnamese status description.
 * @param {string} rawStatus
 * @returns {string}
 */
export function normalizeJtStatus(rawStatus = '') {
  const norm = stripDiacritics(rawStatus);
  if (!norm) return 'Đang cập nhật';
  if (norm.includes('ky nhan') || norm.includes('da giao') || norm.includes('giao thanh cong')) {
    return 'Đã giao thành công';
  }
  if (norm.includes('dang giao') || norm.includes('phat hang')) {
    return 'Đang giao hàng đến bạn';
  }
  if (norm.includes('trung chuyen') || norm.includes('dang van chuyen') || norm.includes('nhap kho') || norm.includes('xuat kho')) {
    return 'Đang trung chuyển';
  }
  if (norm.includes('cho lay') || norm.includes('da tao don') || norm.includes('chua lay')) {
    return 'Đang chờ bưu tá lấy hàng';
  }
  if (norm.includes('hoan') || norm.includes('tra hang') || norm.includes('that bai') || norm.includes('su co')) {
    return 'Đang có sự cố / hoàn hàng';
  }
  return rawStatus.trim();
}

/**
 * Evaluates a J&T lookup result and returns either a reply or a mandatory Human Handoff.
 * @param {object} jtResult
 * @returns {{ matched: boolean, action?: 'reply' | 'handoff', replyText?: string, handoffReason?: string, normalizedStatus?: string }}
 */
export function adviseJtOrder(jtResult) {
  if (!jtResult || typeof jtResult !== 'object') {
    return { matched: false };
  }

  if (jtResult.authError) {
    return {
      matched: true,
      action: 'handoff',
      handoffReason: 'J&T Express hết phiên đăng nhập (cần đăng nhập lại https://shop.jtexpress.vn/orderTable)',
    };
  }

  if (jtResult.ambiguous || (Array.isArray(jtResult.orders) && jtResult.orders.length > 1)) {
    const count = jtResult.orderCount || jtResult.orders?.length || 2;
    return {
      matched: true,
      action: 'handoff',
      handoffReason: `Tìm thấy ${count} đơn J&T trùng SĐT — cần nhân viên đối chiếu đúng mã vận đơn`,
    };
  }

  if (!jtResult.found) {
    return { matched: false };
  }

  const normalizedStatus = normalizeJtStatus(jtResult.status || jtResult.rawStatus || '');
  const trackingPart = jtResult.trackingId ? ` (mã vận đơn ${jtResult.trackingId})` : '';
  const detailParts = [
    jtResult.location ? `tại ${jtResult.location}` : '',
    jtResult.updatedAt ? `cập nhật lúc ${jtResult.updatedAt}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  if (normalizedStatus === 'Đang có sự cố / hoàn hàng') {
    return {
      matched: true,
      action: 'handoff',
      normalizedStatus,
      handoffReason: `Đơn J&T${trackingPart} đang có trạng thái: ${jtResult.status || normalizedStatus}`,
    };
  }

  const extra = detailParts ? ` (${detailParts})` : '';
  return {
    matched: true,
    action: 'reply',
    normalizedStatus,
    replyText: `Dạ shop kiểm tra trên J&T Express thì đơn của mình${trackingPart} hiện đang ở trạng thái: ${normalizedStatus}${extra}. Mình vui lòng chú ý điện thoại nhận hàng giúp shop nhé ạ!`,
  };
}
