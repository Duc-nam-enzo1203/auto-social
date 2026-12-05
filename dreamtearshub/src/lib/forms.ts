import { parseDateInput } from "@/lib/format";

export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  at?: number;
};

export const success = (message?: string): ActionState => ({ ok: true, message, at: Date.now() });
export const failure = (error: string): ActionState => ({ ok: false, error, at: Date.now() });

export function str(fd: FormData, key: string) {
  const value = fd.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function optStr(fd: FormData, key: string) {
  return str(fd, key) || null;
}

export function optInt(fd: FormData, key: string) {
  const raw = str(fd, key);
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

/** Accepts "300000", "300.000", "300k", "1,5tr", "15 triệu". */
export function money(fd: FormData, key: string) {
  const raw = str(fd, key);
  const short = raw.match(/^(\d+(?:[.,]\d+)?)\s*(k|nghìn|ngàn|tr|triệu|trieu|m)$/i);
  if (short) {
    const base = Number.parseFloat(short[1].replace(",", "."));
    return Math.round(base * (/^(k|nghìn|ngàn)$/i.test(short[2]) ? 1e3 : 1e6));
  }
  const digits = raw.replace(/[^\d-]/g, "");
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : 0;
}

/** Like `money` but an empty field stays null. */
export function optMoney(fd: FormData, key: string) {
  return str(fd, key) ? Math.max(0, money(fd, key)) : null;
}

export function optFloat(fd: FormData, key: string) {
  const raw = str(fd, key).replace(",", ".");
  if (!raw) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

export function optDate(fd: FormData, key: string) {
  return parseDateInput(fd.get(key));
}

export function bool(fd: FormData, key: string) {
  const value = fd.get(key);
  return value === "on" || value === "true" || value === "1";
}

export function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function isUniqueError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: string }).code === "P2002";
}
