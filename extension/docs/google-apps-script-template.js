/**
 * Google Apps Script cho bảng có sẵn: "ĐƠN NGOÀI DREAM TEARS - PT.NAM ĐOÀN"
 * Cấu trúc 9 cột (A -> I):
 *   A: STT | B: TÊN KH | C: SĐT | D: ĐỊA CHỈ | E: SP | F: SL | G: TRẠNG THÁI | H: COD | I: Cọc Tiền
 *
 * Cách cài đặt:
 * 1. Mở Google Sheet -> Tiện ích mở rộng -> Apps Script (hoặc dán vào project Apps Script đang mở).
 * 2. Dán toàn bộ code này vào Mã.gs và bấm Lưu (Ctrl + S).
 * 3. Bấm Triển khai (Deploy) -> Tùy chọn triển khai mới -> Ứng dụng web (Web app):
 *    - Thực thi dưới danh nghĩa: Tôi (Me)
 *    - Ai có quyền truy cập: Bất kỳ ai (Anyone)
 * 4. Copy URL Web App (.../exec) dán vào Extension AutoSocial -> Settings -> Google Apps Script Web App URL.
 */

const SPREADSHEET_ID = '1xr4XiBLOy2WLsy-BWtEIHZgv8ny0RPTgcxENVJcPiPg';
const TARGET_GID = 557352199;

function getTargetSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === TARGET_GID) {
      return sheets[i];
    }
  }
  return sheets[0];
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function findExistingRow(sheet, { phone }) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const targetPhone = normalizePhone(phone);
  if (!targetPhone) return null;

  const data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  for (let i = data.length - 1; i >= 0; i--) {
    const row = data[i];
    const rowName = String(row[1] || '').trim();
    const rowPhone = normalizePhone(row[2]);
    if (!rowName && !rowPhone) continue;

    const rowStatus = String(row[6] || '').trim().toLowerCase();
    const isClosed = rowStatus === 'hoàn tất' || rowStatus === 'đã hủy' || rowStatus === 'hủy';
    if (isClosed) continue;

    if (rowPhone && rowPhone === targetPhone) {
      return {
        rowNumber: i + 2,
        stt: row[0],
        customerName: rowName,
        phone: String(row[2] || ''),
        address: String(row[3] || ''),
        itemSpec: String(row[4] || ''),
        quantity: row[5],
        status: String(row[6] || ''),
        cod: row[7],
        deposit: row[8],
      };
    }
  }
  return null;
}

/**
 * Tìm dòng đầu tiên mà cột B (TÊN KH) đang trống để không bị ghi đè xuống dưới các dòng đã đánh sẵn STT.
 */
function findNextEmptyRowByColB(sheet) {
  const lastRow = Math.max(2, sheet.getLastRow());
  const colB = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  for (let i = 0; i < colB.length; i++) {
    if (String(colB[i][0] || '').trim() === '') {
      return i + 2;
    }
  }
  return lastRow + 1;
}

function countUsedRows(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  const colB = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  return colB.filter((r) => String(r[0] || '').trim() !== '').length;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  const sheet = getTargetSheet();

  if (action === 'ping') {
    return jsonResponse({
      ok: true,
      sheetName: sheet.getName(),
      rows: countUsedRows(sheet),
    });
  }

  if (action === 'checkExisting') {
    const existing = findExistingRow(sheet, {
      phone: e.parameter.phone,
    });
    return jsonResponse({ ok: true, exists: Boolean(existing), record: existing });
  }

  return jsonResponse({ ok: false, error: 'Unsupported action' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action || 'appendOrder';
    const sheet = getTargetSheet();

    if (action === 'checkExisting') {
      const existing = findExistingRow(sheet, body);
      return jsonResponse({ ok: true, exists: Boolean(existing), record: existing });
    }

    if (action === 'appendOrder') {
      const existing = findExistingRow(sheet, { phone: body.phone });
      if (existing && !body.allowDuplicate) {
        return jsonResponse({ ok: true, created: false, duplicate: true, record: existing });
      }

      const targetRow = findNextEmptyRowByColB(sheet);
      const currentStt = sheet.getRange(targetRow, 1).getValue();
      const sttValue = currentStt !== '' && currentStt !== null ? currentStt : targetRow;

      const itemSpec = String(body.itemSpec || '').trim();
      const qty = body.quantity || (itemSpec ? itemSpec.split('+').filter(Boolean).length : 1);
      const statusText = body.status || (body.orderType === 'Đơn đổi' ? 'Đơn đổi' : 'Chờ xử lý');

      // Ghi đúng vào 9 cột A..I
      sheet.getRange(targetRow, 1, 1, 9).setValues([[
        sttValue,                   // A: STT
        body.customerName || '',    // B: TÊN KH
        body.phone || '',           // C: SĐT
        body.address || '',         // D: ĐỊA CHỈ
        itemSpec,                   // E: SP
        qty,                        // F: SL
        statusText,                 // G: TRẠNG THÁI
        body.cod || '',             // H: COD
        body.deposit || '',         // I: Cọc Tiền
      ]]);

      return jsonResponse({
        ok: true,
        created: true,
        duplicate: false,
        rowNumber: targetRow,
      });
    }

    return jsonResponse({ ok: false, error: 'Unsupported action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
