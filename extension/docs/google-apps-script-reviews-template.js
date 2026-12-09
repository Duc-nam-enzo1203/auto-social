/**
 * Google Apps Script cho bảng: "2 - BOT - Dữ Liệu Hoàn Hàng Trả Tiền - Đánh Giá"
 * Đọc & cập nhật tab thứ 3 ("Đánh giá", gid=2) phục vụ Extension AutoSocial nhắn tin CSKH.
 *
 * Cấu trúc 14 cột (A -> N) trên tab "Đánh giá":
 *   A: STT
 *   B: Ngày đánh giá
 *   C: Mã đơn
 *   D: Mã SP
 *   E: Phân loại
 *   F: Sao
 *   G: Nội dung
 *   H: Có ảnh
 *   I: Việc cần làm
 *   J: Câu trả lời cũ cần sửa
 *   K: Mẫu nội dung (tự tạo, không gõ vào cột này)
 *   L: Ngày xử lý
 *   M: Kết quả
 *   N: Ghi chú
 *
 * Cách cài đặt:
 * 1. Mở Google Sheet Đánh giá -> Tiện ích mở rộng -> Apps Script.
 * 2. Dán toàn bộ code này vào Mã.gs và bấm Lưu (Ctrl + S).
 * 3. Triển khai -> Quản lý các bản triển khai -> Web App (Thực thi: Tôi / Me, Quyền truy cập: Bất kỳ ai / Anyone).
 * 4. Copy URL Web App (.../exec) dán vào ô "Apps Script URL (Sheet Đánh giá)" trong AutoSocial Side Panel.
 */

const REVIEW_SHEET_NAME = 'Đánh giá';
const REVIEW_SHEET_GID = 2;

function getReviewSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === REVIEW_SHEET_NAME.toLowerCase()) {
      return sheets[i];
    }
  }
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === REVIEW_SHEET_GID) {
      return sheets[i];
    }
  }
  return sheets[2] || sheets[0];
}

function formatDateCell(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy');
  }
  return String(val || '').trim();
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function listReviews(includeDone) {
  const sheet = getReviewSheet();
  if (!sheet) return { ok: false, error: 'Không tìm thấy tab Đánh giá' };
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { ok: true, sheetName: sheet.getName(), total: 0, reviews: [] };

  const values = sheet.getRange(2, 1, lastRow - 1, 14).getValues();
  const reviews = [];

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const orderId = String(r[2] || '').replace(/^#/, '').trim();
    if (!orderId) continue;

    const result = String(r[12] || '').trim();
    const isPendingStatus = !result || /^chưa làm$/i.test(result);
    if (!includeDone && !isPendingStatus) continue;

    const todo = String(r[8] || '').trim();
    const suggestedMessage = String(r[10] || '').trim();
    const isReportOnly =
      /^\[BÁO CÁO/i.test(suggestedMessage) || /^báo cáo gỡ/i.test(todo);
    if (!includeDone && isReportOnly) continue;

    reviews.push({
      rowNumber: i + 2,
      stt: r[0],
      reviewDate: formatDateCell(r[1]),
      orderId,
      productCode: String(r[3] || '').trim(),
      variant: String(r[4] || '').trim(),
      stars: Number(r[5]) || 0,
      content: String(r[6] || '').trim(),
      hasPhoto: String(r[7] || '').trim(),
      todo: String(r[8] || '').trim(),
      needFixOldReply: String(r[9] || '').trim(),
      suggestedMessage: String(r[10] || '').trim(),
      processedDate: formatDateCell(r[11]),
      result,
      note: String(r[13] || '').trim(),
    });
  }

  return {
    ok: true,
    sheetName: sheet.getName(),
    total: reviews.length,
    reviews,
  };
}

function markReviewResult(body) {
  const sheet = getReviewSheet();
  if (!sheet) return { ok: false, error: 'Không tìm thấy tab Đánh giá' };

  const orderId = String(body.orderId || '').replace(/^#/, '').trim();
  let rowNumber = Number(body.rowNumber) || 0;
  const lastRow = sheet.getLastRow();

  if (rowNumber < 2 || rowNumber > lastRow) {
    if (!orderId) return { ok: false, error: 'Thiếu orderId hoặc rowNumber' };
    const colC = sheet.getRange(2, 3, Math.max(1, lastRow - 1), 1).getValues();
    for (let i = 0; i < colC.length; i++) {
      if (String(colC[i][0] || '').replace(/^#/, '').trim() === orderId) {
        rowNumber = i + 2;
        break;
      }
    }
  }

  if (rowNumber < 2) {
    return { ok: false, error: 'Không tìm thấy dòng có mã đơn ' + orderId };
  }

  const todayStr =
    String(body.processedDate || '').trim() ||
    Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'd/M/yyyy');
  const resultText = String(body.result || 'Đã nhắn khách').trim();

  sheet.getRange(rowNumber, 12).setValue(todayStr); // Cột L: Ngày xử lý
  sheet.getRange(rowNumber, 13).setValue(resultText); // Cột M: Kết quả

  if (body.note) {
    const existingNote = String(sheet.getRange(rowNumber, 14).getValue() || '').trim();
    const nextNote = existingNote ? existingNote + '\n' + String(body.note).trim() : String(body.note).trim();
    sheet.getRange(rowNumber, 14).setValue(nextNote);
  }

  return { ok: true, rowNumber, orderId, processedDate: todayStr, result: resultText };
}

function saveReviewScreenshot(body) {
  const sheet = getReviewSheet();
  if (!sheet) return { ok: false, error: 'Không tìm thấy tab Đánh giá' };

  const orderId = String(body.orderId || '').replace(/^#/, '').trim();
  if (!orderId) return { ok: false, error: 'Thiếu orderId' };

  const lastRow = sheet.getLastRow();
  let rowNumber = 0;
  if (lastRow >= 2) {
    const colC = sheet.getRange(2, 3, lastRow - 1, 1).getValues();
    for (let i = 0; i < colC.length; i++) {
      if (String(colC[i][0] || '').replace(/^#/, '').trim() === orderId) {
        rowNumber = i + 2;
        break;
      }
    }
  }
  if (rowNumber < 2) {
    return { ok: false, error: 'Không tìm thấy dòng có mã đơn ' + orderId };
  }

  const fileName = String(body.fileName || orderId + '.png').trim();
  const base64 = String(body.imageBase64 || '').trim();
  let driveUrl = '';

  if (base64) {
    try {
      const folderName = 'AutoSocial - Ảnh Đánh Giá';
      const folders = DriveApp.getFoldersByName(folderName);
      const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
      const bytes = Utilities.base64Decode(base64);
      const blob = Utilities.newBlob(bytes, 'image/png', fileName);
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      driveUrl = file.getUrl();
    } catch (driveErr) {
      // Fallback gracefully if DriveApp is not authorized yet
    }
  }

  const noteLine = driveUrl ? '📸 Ảnh đánh giá: ' + driveUrl : '📸 ' + fileName;
  const existingNote = String(sheet.getRange(rowNumber, 14).getValue() || '').trim();
  const nextNote = existingNote ? existingNote + '\n' + noteLine : noteLine;
  sheet.getRange(rowNumber, 14).setValue(nextNote); // Cột N: Ghi chú

  return { ok: true, rowNumber, orderId, driveUrl, noteValue: noteLine };
}

function doGet(e) {
  const action = String(e?.parameter?.action || 'ping').trim();
  if (action === 'ping') {
    const sheet = getReviewSheet();
    return jsonOut({
      ok: Boolean(sheet),
      sheetName: sheet ? sheet.getName() : '',
      rows: sheet ? Math.max(0, sheet.getLastRow() - 1) : 0,
    });
  }
  if (action === 'listReviews') {
    const includeDone = String(e?.parameter?.includeDone || '') === 'true';
    return jsonOut(listReviews(includeDone));
  }
  return jsonOut({ ok: false, error: 'Unknown action: ' + action });
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse(e?.postData?.contents || '{}');
  } catch (err) {
    return jsonOut({ ok: false, error: 'Invalid JSON body' });
  }
  const action = String(body.action || '').trim();
  if (action === 'listReviews') {
    return jsonOut(listReviews(Boolean(body.includeDone)));
  }
  if (action === 'markReviewResult') {
    return jsonOut(markReviewResult(body));
  }
  if (action === 'uploadReviewScreenshot') {
    return jsonOut(saveReviewScreenshot(body));
  }
  return jsonOut({ ok: false, error: 'Unknown action: ' + action });
}
