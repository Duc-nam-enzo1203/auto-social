/** Pure parsing helpers for "Lên đơn nhanh": pasted sheet rows → raw orders. Shared by server and client. */

export type RawItem = { text: string; quantity: number };
export type RawOrder = { name: string; phone: string; address: string; items: RawItem[]; status: string; cod: number | null };

type Column = "name" | "phone" | "address" | "product" | "quantity" | "status" | "cod";

const HEADERS: Record<Column, string[]> = {
  name: ["TEN KH", "TEN", "KHACH HANG", "TEN KHACH", "TEN KHACH HANG", "HO TEN", "NGUOI NHAN"],
  phone: ["SDT", "SO DIEN THOAI", "DIEN THOAI", "PHONE", "SDT NGUOI NHAN"],
  address: ["DIA CHI", "ADDRESS", "DIA CHI NHAN", "DIA CHI GIAO HANG"],
  product: ["SP", "SAN PHAM", "SKU", "MA SP", "HANG", "TEN SP", "TEN SAN PHAM"],
  quantity: ["SL", "SO LUONG", "QTY"],
  status: ["TRANG THAI", "GHI CHU", "NOTE"],
  cod: ["COD", "TIEN THU", "THU HO", "TONG TIEN", "TIEN COD", "TIEN"],
};
const DEFAULT_ORDER: Column[] = ["name", "phone", "address", "product", "quantity", "status", "cod"];

export function stripAccents(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

/** Matching key for SKUs: accent-free, upper-case, letters and digits only ("NW6 - Xám - XL" → "NW6XAMXL"). */
export function skuKey(value: string) {
  return stripAccents(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Removes trailing "(…)" remarks such as "(Hàng cao cấp)"; returns the code and the remark. */
export function splitRemark(text: string) {
  const remarks: string[] = [];
  const code = text.replace(/\(([^)]*)\)/g, (_, r: string) => {
    if (r.trim()) remarks.push(r.trim());
    return " ";
  });
  return { code: code.replace(/\s+/g, " ").trim(), remark: remarks.join("; ") };
}

const headerKey = (cell: string) => stripAccents(cell).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function columnOf(cell: string): Column | null {
  const key = headerKey(cell);
  if (!key) return null;
  for (const [col, names] of Object.entries(HEADERS) as [Column, string[]][]) if (names.includes(key)) return col;
  return null;
}

export function normalizePhone(value: string) {
  let digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+84")) digits = "0" + digits.slice(3);
  digits = digits.replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length === 11) digits = "0" + digits.slice(2);
  if (digits.length === 9 && !digits.startsWith("0")) digits = "0" + digits;
  return digits;
}

const looksLikePhone = (value: string) => /^\d{9,11}$/.test(normalizePhone(value)) && !/[a-z]/i.test(value);

/** "500.000", "500,000", "500k", "1tr2" → VND. Empty → null. */
export function parseMoney(value: string): number | null {
  const v = stripAccents(value).toLowerCase().replace(/\s|đ|d|vnd/g, "");
  if (!v) return null;
  const tr = v.match(/^(\d+(?:[.,]\d+)?)(tr|m)(\d*)$/);
  if (tr) {
    const base = Number(tr[1].replace(",", ".")) * 1_000_000;
    return Math.round(base + (tr[3] ? Number(tr[3].padEnd(3, "0").slice(0, 3)) * 1000 : 0));
  }
  const k = v.match(/^(\d+(?:[.,]\d+)?)k$/);
  if (k) return Math.round(Number(k[1].replace(",", ".")) * 1000);
  const n = Number(v.replace(/[.,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "SKU x2", "2 x SKU", "SKU ×2" → item. */
function parseItemText(line: string, fallbackQty: number): RawItem {
  const text = line.trim();
  const tail = text.match(/^(.*\S)\s+[x×*]\s*(\d{1,3})$/i) ?? text.match(/^(.*\S)\s*[×*]\s*(\d{1,3})$/);
  if (tail) return { text: tail[1].trim(), quantity: Number(tail[2]) };
  const head = text.match(/^(\d{1,3})\s*[x×*]\s+(.+)$/i);
  if (head) return { text: head[2].trim(), quantity: Number(head[1]) };
  return { text, quantity: fallbackQty };
}

function splitLines(cell: string) {
  return cell.split(/\r?\n|;|\s\+\s/).map((s) => s.trim()).filter(Boolean);
}

function toRawOrder(cells: Partial<Record<Column, string>>): RawOrder | null {
  const name = (cells.name ?? "").trim();
  const products = splitLines(cells.product ?? "");
  if (!name && products.length === 0) return null;
  const qtyLines = splitLines(cells.quantity ?? "").map((q) => Math.max(1, Number(q.replace(/\D/g, "")) || 1));
  const items = products.map((p, i) => parseItemText(p, qtyLines[i] ?? (products.length === 1 ? (qtyLines[0] ?? 1) : 1)));
  return {
    name,
    phone: normalizePhone(cells.phone ?? ""),
    address: (cells.address ?? "").replace(/\s+/g, " ").trim(),
    items,
    status: (cells.status ?? "").replace(/\s+/g, " ").trim(),
    cod: parseMoney(cells.cod ?? ""),
  };
}

/** Tab-separated text as copied from Excel / Google Sheets, honouring quoted multi-line cells. */
function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function mapRows(rows: string[][]): RawOrder[] | null {
  if (rows.length === 0) return null;
  const headerCols = rows[0].map(columnOf);
  const hasHeader = headerCols.filter(Boolean).length >= 2 && headerCols.includes("product");
  let cols: (Column | null)[];
  let body: string[][];
  if (hasHeader) {
    cols = headerCols;
    body = rows.slice(1);
  } else if (rows[0].length >= 4 && looksLikePhone(rows[0][1] ?? "")) {
    cols = DEFAULT_ORDER;
    body = rows;
  } else return null;

  const orders: RawOrder[] = [];
  for (const r of body) {
    const cells: Partial<Record<Column, string>> = {};
    cols.forEach((c, i) => {
      if (c && r[i] !== undefined && cells[c] === undefined) cells[c] = r[i];
    });
    const order = toRawOrder(cells);
    if (order) orders.push(order);
  }
  return orders;
}

/** One cell per line: a header block followed by values in the same order (blank lines ignored). */
function parseVertical(text: string): RawOrder[] | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cols: Column[] = [];
  while (cols.length < lines.length) {
    const c = columnOf(lines[cols.length]);
    if (!c || cols.includes(c)) break;
    cols.push(c);
  }
  if (cols.length < 3 || !cols.includes("product")) return null;
  const values = lines.slice(cols.length);
  if (values.length === 0 || values.length % cols.length !== 0) return null;
  const rows: string[][] = [];
  for (let i = 0; i < values.length; i += cols.length) rows.push(values.slice(i, i + cols.length));
  return mapRows([cols.map((c) => HEADERS[c][0]), ...rows]);
}

/** Returns null when the text is not a recognisable table (caller may fall back to AI). */
export function parseOrderTable(text: string): RawOrder[] | null {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const result = trimmed.includes("\t") ? mapRows(parseTsv(trimmed)) : parseVertical(trimmed);
  return result && result.length ? result : null;
}

export type OrderPrefix = { kind: "SALE" } | { kind: "EXCHANGE"; fee: number; rest: string } | { kind: "KOC"; handle: string };

/** Shop naming convention: "DT20 - Nhi" = exchange with 20k fee, "DT - …" = free exchange, "DREAM TEARS - handle" = KOC sample. */
export function parsePrefix(name: string): OrderPrefix {
  // "DREAM TEARS" is often mistyped (TEARAS, TAERS…) or joined with " x ", so accept "DR… T…" as the brand.
  const m = name.match(/^\s*(dr[a-z]*\s*t[a-z]*|dt\s*(\d+)?)\s*(?:[-–—:]|\sx\s|\s+)\s*(.*)$/i);
  if (!m) return { kind: "SALE" };
  const rest = m[3].trim();
  if (/^dr/i.test(m[1])) return { kind: "KOC", handle: rest.replace(/^@/, "") };
  const n = m[2] ? Number(m[2]) : 0;
  return { kind: "EXCHANGE", fee: n >= 1000 ? n : n * 1000, rest };
}

export const EMPTY_STATUS = /^(chua co thong tin|khong co|none|-+)$/i;
