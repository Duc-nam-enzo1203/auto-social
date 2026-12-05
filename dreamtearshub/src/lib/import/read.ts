import ExcelJS from "exceljs";

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 2000;

export class ImportFileError extends Error {}

export type CellValue = ExcelJS.CellValue;
export type SheetRow = { row: number; cells: Map<string, CellValue> };

/** Lowercase, no Vietnamese diacritics, no punctuation: "Địa chỉ nhận mẫu *" → "diachinhanmau". */
export function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function unwrap(value: CellValue): CellValue {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    if ("result" in value) return unwrap(value.result as CellValue);
    if ("richText" in value) return value.richText.map((r) => r.text).join("");
    if ("text" in value) return unwrap(value.text as CellValue);
    if ("error" in value) return null;
  }
  return value;
}

export function cellText(value: CellValue): string {
  const v = unwrap(value);
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\s+/g, " ").trim();
}

export function cellNumber(value: CellValue): number | null {
  const v = unwrap(value);
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  const text = cellText(v);
  if (!text) return null;
  const compact = text.match(/^([\d.,]+)\s*([kmb]|tr|tỷ|ty)$/i);
  if (compact) {
    const base = Number.parseFloat(compact[1].replace(",", "."));
    const unit = compact[2].toLowerCase();
    const mult = unit === "k" ? 1e3 : unit === "m" || unit === "tr" ? 1e6 : 1e9;
    return Number.isFinite(base) ? Math.round(base * mult) : null;
  }
  const digits = text.replace(/[^\d-]/g, "");
  if (!digits) return null;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : null;
}

/** Accepts real Excel dates, "dd/mm/yyyy", "dd-mm-yyyy" and "yyyy-mm-dd". Returns undefined when unparseable. */
export function cellDate(value: CellValue): Date | null | undefined {
  const v = unwrap(value);
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate());
  }
  if (typeof v === "number" && v > 59 && v < 80000) {
    const ms = Math.round((v - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  const text = cellText(v);
  let y: number, m: number, d: number;
  const dmy = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const ymd = text.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return undefined;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : undefined;
}

/** Excel drops the leading 0 of phone numbers typed as numbers. */
export function cellPhone(value: CellValue): string | null {
  const text = cellText(value);
  if (!text) return null;
  const compact = text.replace(/[\s.()-]/g, "");
  if (/^\d{9}$/.test(compact) && /^[1-9]/.test(compact)) return `0${compact}`;
  if (/^84\d{9}$/.test(compact)) return `0${compact.slice(2)}`;
  return compact.slice(0, 20);
}

/**
 * Reads the first worksheet. Header row is the first row whose cells match at least two known columns.
 * `aliases` maps normalized header text → column key.
 */
export async function readSheet(buffer: ArrayBuffer, aliases: Map<string, string>, maxRows = IMPORT_MAX_ROWS) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets.find((s) => s.state === "visible" && s.actualRowCount > 0);
  if (!sheet) throw new ImportFileError("File không có dữ liệu.");

  let headerRow = 0;
  let columns = new Map<number, string>();
  for (let r = 1; r <= Math.min(sheet.rowCount, 10) && !headerRow; r++) {
    const found = new Map<number, string>();
    sheet.getRow(r).eachCell((cell, col) => {
      const key = aliases.get(normalizeKey(cellText(cell.value)));
      if (key && ![...found.values()].includes(key)) found.set(col, key);
    });
    if (found.size >= 2) {
      headerRow = r;
      columns = found;
    }
  }
  if (!headerRow) throw new ImportFileError("Không tìm thấy dòng tiêu đề. Hãy dùng file mẫu và giữ nguyên tên cột ở dòng đầu.");

  const rows: SheetRow[] = [];
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells = new Map<string, CellValue>();
    let hasValue = false;
    for (const [col, key] of columns) {
      const value = row.getCell(col).value;
      if (cellText(value)) hasValue = true;
      cells.set(key, value);
    }
    if (!hasValue) continue;
    rows.push({ row: r, cells });
    if (rows.length > maxRows) throw new ImportFileError(`File có quá ${maxRows} dòng. Hãy chia thành nhiều file nhỏ hơn.`);
  }
  return { rows, keys: new Set(columns.values()) };
}
