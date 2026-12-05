/**
 * Google Apps Script cho bảng có sẵn: "ĐƠN NGOÀI DREAM TEARS - PT.NAM ĐOÀN"
 * Hỗ trợ nhiều tab theo ngày (VD: "5/12", "4/12", "30/11"...)
 * Cấu trúc 9 cột (A -> I):
 *   A: STT | B: TÊN KH | C: SĐT | D: ĐỊA CHỈ | E: SP | F: SL | G: TRẠNG THÁI | H: COD | I: Cọc Tiền
 *
 * Cách cài đặt / cập nhật:
 * 1. Mở Google Sheet -> Tiện ích mở rộng -> Apps Script.
 * 2. Dán toàn bộ code này vào Mã.gs và bấm Lưu (Ctrl + S).
 * 3. Bấm Triển khai (Deploy) -> Quản lý các bản triển khai -> Sửa (biểu tượng bút chì) -> Phiên bản mới -> Triển khai.
 *    (Nếu triển khai lần đầu: Thực thi dưới danh nghĩa Tôi (Me), Ai có quyền truy cập: Bất kỳ ai (Anyone)).
 * 4. Copy URL Web App (.../exec) dán vào DreamTearsHub (/settings) và Extension AutoSocial.
 */

const SPREADSHEET_ID = '1xr4XiBLOy2WLsy-BWtEIHZgv8ny0RPTgcxENVJcPiPg';
const TARGET_GID = 557352199;

function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
}

/**
 * Chuẩn hóa chuỗi ngày ("2026-12-05" hoặc "5/12") thành các tên tab ứng viên ["5/12", "05/12", "5-12", "05-12"].
 */
function buildDateTabCandidates(dateStr) {
  const raw = String(dateStr || '').trim();
  if (!raw) return [];
  let day = 0;
  let month = 0;

  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const dm = raw.match(/^(\d{1,2})[\/\-](\d{1,2})/);
    if (dm) {
      day = Number(dm[1]);
      month = Number(dm[2]);
    }
  }
  if (!day || !month) return [];
  const d2 = day < 10 ? '0' + day : String(day);
  const m2 = month < 10 ? '0' + month : String(month);
  return [`${day}/${month}`, `${d2}/${m2}`, `${day}-${month}`, `${d2}-${m2}`];
}

function getTargetSheet(dateStr, createIfMissing) {
  const ss = getSpreadsheet();
  const sheets = ss.getSheets();

  const candidates = buildDateTabCandidates(dateStr);
  if (candidates.length > 0) {
    for (let c = 0; c < candidates.length; c++) {
      for (let i = 0; i < sheets.length; i++) {
        if (sheets[i].getName().trim() === candidates[c]) {
          return sheets[i];
        }
      }
    }
    if (createIfMissing) {
      const templateSheet = getDefaultSheet(sheets);
      const newSheet = ss.insertSheet(candidates[0]);
      if (templateSheet && templateSheet.getLastRow() >= 1) {
        const header = templateSheet.getRange(1, 1, 1, 9).getValues();
        newSheet.getRange(1, 1, 1, 9).setValues(header);
      } else {
        newSheet.getRange(1, 1, 1, 9).setValues([['STT', 'TÊN KH', 'SĐT', 'ĐỊA CHỈ', 'SP', 'SL', 'TRẠNG THÁI', 'COD', 'Cọc Tiền']]);
      }
      return newSheet;
    }
    return null;
  }

  return getDefaultSheet(sheets);
}

function getDefaultSheet(sheets) {
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === TARGET_GID) {
      return sheets[i];
    }
  }
  return sheets[sheets.length - 1] || sheets[0];
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function readSheetOrders(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  const list = [];
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const customerName = String(row[1] || '').trim();
    const phone = String(row[2] || '').trim();
    const itemSpec = String(row[4] || '').trim();
    if (!customerName && !phone && !itemSpec) continue;

    list.push({
      rowNumber: i + 2,
      stt: row[0],
      customerName: customerName || 'Khách hàng',
      phone,
      address: String(row[3] || '').trim(),
      itemSpec,
      quantity: Number(row[5]) || 1,
      status: String(row[6] || '').trim(),
      cod: Number(String(row[7] || '').replace(/\D/g, '')) || 0,
      deposit: Number(String(row[8] || '').replace(/\D/g, '')) || 0,
    });
  }
  return list;
}

function findExistingRow(sheet, { phone, customerName }) {
  if (!sheet) return null;
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const targetPhone = normalizePhone(phone);
  const targetName = String(customerName || '').trim().toLowerCase();
  if (!targetPhone && !targetName) return null;

  const data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  for (let i = data.length - 1; i >= 0; i--) {
    const row = data[i];
    const rowName = String(row[1] || '').trim();
    const rowPhone = normalizePhone(row[2]);
    if (!rowName && !rowPhone) continue;

    const rowStatus = String(row[6] || '').trim().toLowerCase();
    const isClosed = rowStatus === 'hoàn tất' || rowStatus === 'đã hủy' || rowStatus === 'hủy';
    if (isClosed) continue;

    const matchedByPhone = targetPhone && rowPhone && rowPhone === targetPhone;
    const matchedByName = !targetPhone && targetName && rowName.toLowerCase() === targetName;
    if (matchedByPhone || matchedByName) {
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
  if (!sheet) return 0;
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
  const dateStr = (e && e.parameter && e.parameter.date) || '';
  const sheet = getTargetSheet(dateStr, false);

  if (action === 'ping') {
    const fallbackSheet = sheet || getTargetSheet('', false);
    return jsonResponse({
      ok: true,
      sheetName: fallbackSheet ? fallbackSheet.getName() : '',
      rows: countUsedRows(fallbackSheet),
    });
  }

  if (action === 'listOrders') {
    if (!sheet) {
      return jsonResponse({ ok: true, sheetName: '', orders: [] });
    }
    return jsonResponse({
      ok: true,
      sheetName: sheet.getName(),
      orders: readSheetOrders(sheet),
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
    const dateStr = body.date || '';

    if (action === 'checkExisting') {
      const sheet = getTargetSheet(dateStr, false);
      const existing = findExistingRow(sheet, body);
      return jsonResponse({ ok: true, exists: Boolean(existing), record: existing });
    }

    if (action === 'appendOrder') {
      const sheet = getTargetSheet(dateStr, true);
      const existing = findExistingRow(sheet, { phone: body.phone, customerName: body.customerName });
      if (existing && !body.allowDuplicate) {
        return jsonResponse({ ok: true, created: false, duplicate: true, record: existing });
      }

      const targetRow = findNextEmptyRowByColB(sheet);
      const currentStt = sheet.getRange(targetRow, 1).getValue();
      const sttValue = currentStt !== '' && currentStt !== null ? currentStt : targetRow;

      const itemSpec = String(body.itemSpec || '').trim();
      const qty = body.quantity || (itemSpec ? itemSpec.split('+').filter(Boolean).length : 1);
      const statusText =
        body.status !== undefined && body.status !== null
          ? String(body.status)
          : body.orderType === 'Đơn đổi'
            ? 'Đơn đổi'
            : 'Chờ xử lý';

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
        sheetName: sheet.getName(),
        rowNumber: targetRow,
      });
    }

    return jsonResponse({ ok: false, error: 'Unsupported action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
