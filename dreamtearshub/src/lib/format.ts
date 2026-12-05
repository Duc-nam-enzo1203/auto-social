const vnd = new Intl.NumberFormat("vi-VN");

export function formatVnd(value: number | bigint | null | undefined) {
  return `${vnd.format(Number(value ?? 0))} ₫`;
}

export function formatNumber(value: number | bigint | null | undefined) {
  return vnd.format(Number(value ?? 0));
}

export function formatCompact(value: number | bigint | null | undefined) {
  const n = Number(value ?? 0);
  if (n >= 1_000_000_000) return `${trim(n / 1_000_000_000)}B`;
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}K`;
  return String(n);
}

export function formatMoneyShort(value: number) {
  if (Math.abs(value) >= 1_000_000_000) return `${trim(value / 1_000_000_000)} tỷ`;
  if (Math.abs(value) >= 1_000_000) return `${trim(value / 1_000_000)} tr`;
  if (Math.abs(value) >= 1_000) return `${trim(value / 1_000)}k`;
  return String(value);
}

function trim(n: number) {
  return n.toFixed(n >= 100 ? 0 : 1).replace(/\.0$/, "").replace(".", ",");
}

export function formatDate(value: Date | null | undefined) {
  if (!value) return "—";
  return value.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDateTime(value: Date | null | undefined) {
  if (!value) return "—";
  return value.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDayMonth(value: Date) {
  return value.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

const weekdays = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
export function weekdayName(value: Date) {
  return weekdays[value.getDay()];
}

/** yyyy-mm-dd in local time, for <input type="date"> and URL params. */
export function toDateInput(value: Date | null | undefined) {
  if (!value) return "";
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDateInput(value: FormDataEntryValue | string | null | undefined): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

/** Letters/digits only, by code point: slicing UTF-16 units splits emoji and fancy-font names into lone surrogates. */
export function initials(name: string) {
  const parts = name
    .split(/\s+/)
    .map((part) => Array.from(part).filter((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((chars) => chars.length > 0);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).join("").toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function percentChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}
