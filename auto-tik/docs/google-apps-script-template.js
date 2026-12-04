/**
 * Google Apps Script template for Auto-Chat-Store (DonHang_DonDoi).
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this code and save.
 * 3. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Copy the Web App URL (https://script.google.com/macros/s/.../exec) into the Extension Side Panel.
 */

const SHEET_NAME = 'DonHang_DonDoi';
const HEADERS = [
  'Thời gian tạo',
  'Kênh',
  'Loại đơn',
  'ID Khách hàng',
  'Tên khách',
  'SĐT',
  'Địa chỉ',
  'Mã đơn sàn',
  'Sản phẩm / Màu / Size',
  'Ghi chú',
  'Trạng thái xử lý',
];

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function findExistingRow(sheet, { customerId, phone, platformOrderId }) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const data = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  const targetPhone = normalizePhone(phone);
  const targetCustomerId = String(customerId || '').trim();
  const targetOrderId = String(platformOrderId || '').trim();

  // Search from newest to oldest
  for (let i = data.length - 1; i >= 0; i--) {
    const row = data[i];
    const rowCustomerId = String(row[3] || '').trim();
    const rowPhone = normalizePhone(row[5]);
    const rowOrderId = String(row[7] || '').trim();
    const rowStatus = String(row[10] || '').trim().toLowerCase();

    // Ignore already completed/cancelled rows if looking for active open orders
    const isClosed = rowStatus === 'hoàn tất' || rowStatus === 'đã hủy';
    if (isClosed) continue;

    const matchOrder = targetOrderId && rowOrderId && targetOrderId === rowOrderId;
    const matchCustomer = targetCustomerId && rowCustomerId && targetCustomerId === rowCustomerId;
    const matchPhone = targetPhone && rowPhone && targetPhone === rowPhone;

    if (matchOrder || matchCustomer || matchPhone) {
      return {
        rowNumber: i + 2,
        timestamp: row[0],
        channel: row[1],
        orderType: row[2],
        customerId: row[3],
        customerName: row[4],
        phone: row[5],
        address: row[6],
        platformOrderId: row[7],
        itemSpec: row[8],
        note: row[9],
        status: row[10],
      };
    }
  }
  return null;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  const sheet = getOrCreateSheet();

  if (action === 'ping') {
    return jsonResponse({ ok: true, sheetName: SHEET_NAME, rows: Math.max(0, sheet.getLastRow() - 1) });
  }

  if (action === 'checkExisting') {
    const existing = findExistingRow(sheet, {
      customerId: e.parameter.customerId,
      phone: e.parameter.phone,
      platformOrderId: e.parameter.platformOrderId,
    });
    return jsonResponse({ ok: true, exists: Boolean(existing), record: existing });
  }

  return jsonResponse({ ok: false, error: 'Unsupported action' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action || 'appendOrder';
    const sheet = getOrCreateSheet();

    if (action === 'checkExisting') {
      const existing = findExistingRow(sheet, body);
      return jsonResponse({ ok: true, exists: Boolean(existing), record: existing });
    }

    if (action === 'appendOrder') {
      const existing = findExistingRow(sheet, {
        customerId: body.customerId,
        phone: body.phone,
        platformOrderId: body.platformOrderId,
      });

      if (existing && !body.allowDuplicate) {
        return jsonResponse({ ok: true, created: false, duplicate: true, record: existing });
      }

      const now = body.timestamp || Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
      const rowValues = [
        now,
        body.channel || '',
        body.orderType || 'Đơn đổi',
        body.customerId || '',
        body.customerName || '',
        body.phone || '',
        body.address || '',
        body.platformOrderId || '',
        body.itemSpec || '',
        body.note || '',
        body.status || 'Chờ xử lý',
      ];
      sheet.appendRow(rowValues);
      return jsonResponse({ ok: true, created: true, duplicate: false, rowNumber: sheet.getLastRow() });
    }

    return jsonResponse({ ok: false, error: 'Unsupported action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
