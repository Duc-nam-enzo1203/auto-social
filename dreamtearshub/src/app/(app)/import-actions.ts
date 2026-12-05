"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isAdmin, requireUser, type CurrentUser } from "@/lib/auth";
import { customerType, issuePlatforms, issueStatus, issueType, kocStatus } from "@/lib/labels";
import { PLATFORMS, type PlatformKey } from "@/lib/platforms";
import { parseChannel } from "@/lib/social";
import {
  IMPORT_MAX_BYTES,
  ImportFileError,
  cellDate,
  cellNumber,
  cellPhone,
  cellText,
  normalizeKey,
  readSheet,
  type SheetRow,
} from "@/lib/import/read";
import { IMPORT_KINDS, IMPORT_SPECS, headerAliases, matchOption, type ImportKind } from "@/lib/import/specs";
import type { ImportRowError, ImportState } from "@/lib/import/types";
import { importProducts } from "@/lib/products-import";

const MAX_REPORTED_ERRORS = 100;

class RowError extends Error {}

type Mode = "skip" | "update";
type Outcome = "created" | "updated" | "skipped";

function text(row: SheetRow, key: string, max = 200) {
  const value = cellText(row.cells.get(key) ?? null);
  return value ? value.slice(0, max) : null;
}

function date(row: SheetRow, key: string, label: string) {
  const value = cellDate(row.cells.get(key) ?? null);
  if (value === undefined) throw new RowError(`${label} không hợp lệ (nhập dạng ngày/tháng/năm).`);
  return value;
}

function count(row: SheetRow, key: string) {
  const value = cellNumber(row.cells.get(key) ?? null);
  return value === null ? null : Math.max(0, value);
}

function email(row: SheetRow) {
  const value = text(row, "email", 120);
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new RowError(`Email "${value}" không hợp lệ.`);
  return value;
}

function option<K extends string>(row: SheetRow, key: string, label: string, options: Record<K, { label: string }>) {
  const value = text(row, key);
  if (!value) return null;
  const matched = matchOption(value, options);
  if (!matched) {
    const allowed = Object.values<{ label: string }>(options).map((o) => o.label).join(", ");
    throw new RowError(`${label} "${value}" không hợp lệ. Chọn một trong: ${allowed}.`);
  }
  return matched;
}

/** Drops undefined/null values so updates keep existing data for empty cells. */
function present<T extends Record<string, unknown>>(data: T) {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null && v !== undefined)) as {
    [K in keyof T]?: NonNullable<T[K]>;
  };
}

async function ownerResolver(user: CurrentUser) {
  if (!isAdmin(user)) return () => user.id;
  const users = await db.user.findMany({ where: { active: true }, select: { id: true, name: true, username: true } });
  const byName = new Map<string, number>();
  for (const u of users) {
    byName.set(normalizeKey(u.username), u.id);
    if (!byName.has(normalizeKey(u.name))) byName.set(normalizeKey(u.name), u.id);
  }
  return (row: SheetRow) => {
    const value = text(row, "owner");
    if (!value) return user.id;
    const id = byName.get(normalizeKey(value));
    if (!id) throw new RowError(`Không tìm thấy nhân viên "${value}".`);
    return id;
  };
}

const PLATFORM_HOSTS: [RegExp, PlatformKey][] = [
  [/tiktok\.com/i, "TIKTOK"],
  [/youtube\.com|youtu\.be/i, "YOUTUBE"],
  [/instagram\.com/i, "INSTAGRAM"],
  [/facebook\.com|fb\.com/i, "FACEBOOK"],
  [/threads\.(net|com)/i, "THREADS"],
  [/shopee\./i, "SHOPEE"],
];

function platformOfRow(row: SheetRow, channel: string): PlatformKey {
  const value = text(row, "platform");
  if (value) {
    const matched = matchOption(value, PLATFORMS);
    if (!matched) throw new RowError(`Nền tảng "${value}" không hợp lệ.`);
    return matched;
  }
  const link = `${channel} ${text(row, "profileUrl", 500) ?? ""}`;
  return PLATFORM_HOSTS.find(([pattern]) => pattern.test(link))?.[1] ?? "TIKTOK";
}

function taxonomyCache(kind: "category" | "level") {
  const cache = new Map<string, number>();
  let loaded = false;
  return async (row: SheetRow) => {
    const raw = text(row, kind, 60)?.replace(/\s+/g, " ");
    if (!raw) return null;
    if (!loaded) {
      const items = kind === "category" ? await db.kocCategory.findMany() : await db.kocLevel.findMany();
      for (const item of items) cache.set(normalizeKey(item.name), item.id);
      loaded = true;
    }
    const key = normalizeKey(raw);
    const hit = cache.get(key);
    if (hit) return hit;
    let id: number;
    if (kind === "category") {
      id = (await db.kocCategory.upsert({ where: { name: raw }, create: { name: raw }, update: {} })).id;
    } else {
      const last = await db.kocLevel.aggregate({ _max: { sortOrder: true } });
      id = (await db.kocLevel.upsert({ where: { name: raw }, create: { name: raw, sortOrder: (last._max.sortOrder ?? -1) + 1 }, update: {} })).id;
    }
    cache.set(key, id);
    return id;
  };
}

async function kocImporter(user: CurrentUser, mode: Mode) {
  const ownerOf = await ownerResolver(user);
  const categoryOf = taxonomyCache("category");
  const levelOf = taxonomyCache("level");

  return async (row: SheetRow): Promise<Outcome> => {
    const channel = text(row, "channel", 500) ?? text(row, "profileUrl", 500);
    if (!channel) throw new RowError("Thiếu Kênh.");
    const platform = platformOfRow(row, channel);
    const exactId = channel.replace(/^@/, "");
    const known = await db.koc.findUnique({ where: { platform_channelId: { platform, channelId: exactId } }, select: { id: true } });
    const ref = known ? { channelId: exactId, profileUrl: null } : await parseChannel(platform, channel);
    if (!ref) throw new RowError(`Không nhận ra kênh ${PLATFORMS[platform].label} "${channel}".`);
    const nickname = text(row, "nickname", 120);
    if (!nickname) throw new RowError("Thiếu Tên hiển thị.");

    const likes = count(row, "likes");
    const fields = {
      nickname,
      profileUrl: text(row, "profileUrl", 500) ?? ref.profileUrl,
      followers: count(row, "followers"),
      likes: likes === null ? null : BigInt(likes),
      videos: count(row, "videos"),
      status: option(row, "status", "Trạng thái", kocStatus) as "POTENTIAL" | "CONTACTED" | "ACTIVE" | "PAUSED" | null,
      phone: cellPhone(row.cells.get("phone") ?? null),
      email: email(row),
      zalo: text(row, "zalo", 60),
      address: text(row, "address", 300),
      birthday: date(row, "birthday", "Sinh nhật"),
      notes: text(row, "notes", 2000),
      categoryId: await categoryOf(row),
      levelId: await levelOf(row),
    };
    const ownerId = isAdmin(user) && text(row, "owner") ? ownerOf(row) : null;

    const existing = await db.koc.findUnique({
      where: { platform_channelId: { platform, channelId: ref.channelId } },
      select: { id: true },
    });
    if (existing) {
      if (mode === "skip") return "skipped";
      await db.koc.update({ where: { id: existing.id }, data: present({ ...fields, ownerId }) });
      return "updated";
    }
    await db.koc.create({
      data: {
        ...present(fields),
        platform,
        channelId: ref.channelId,
        nickname,
        ownerId: ownerId ?? user.id,
      },
    });
    return "created";
  };
}

async function customerImporter(user: CurrentUser, mode: Mode) {
  const ownerOf = await ownerResolver(user);

  return async (row: SheetRow): Promise<Outcome> => {
    const name = text(row, "name", 120);
    if (!name) throw new RowError("Thiếu Tên khách.");
    const phone = cellPhone(row.cells.get("phone") ?? null);
    const ownerId = ownerOf(row);
    const fields = {
      name,
      phone,
      email: email(row),
      type: option(row, "type", "Loại", customerType) as "RETAIL" | "WHOLESALE" | null,
      birthday: date(row, "birthday", "Sinh nhật"),
      address: text(row, "address", 300),
      source: text(row, "source", 60),
      note: text(row, "note", 2000),
    };

    const existing = phone ? await db.customer.findFirst({ where: { ownerId, phone }, select: { id: true } }) : null;
    if (existing) {
      if (mode === "skip") return "skipped";
      await db.customer.update({ where: { id: existing.id }, data: present(fields) });
      return "updated";
    }
    await db.customer.create({ data: { ...present(fields), name, ownerId } });
    return "created";
  };
}

async function issueImporter(user: CurrentUser, mode: Mode) {
  const ownerOf = await ownerResolver(user);
  const platformNames = new Map(issuePlatforms.map((p) => [normalizeKey(p), p]));

  return async (row: SheetRow): Promise<Outcome> => {
    const orderCode = text(row, "orderCode", 60);
    if (!orderCode) throw new RowError("Thiếu Mã đơn.");
    const reason = text(row, "reason", 300);
    if (!reason) throw new RowError("Thiếu Lý do.");
    const type = (option(row, "type", "Loại", issueType) ?? "COMPLAINT") as "COMPLAINT" | "SWAP" | "RETURN";
    const platformText = text(row, "platform", 60);
    const ownerId = ownerOf(row);

    const linked = await db.order.findUnique({ where: { code: orderCode }, select: { id: true, ownerId: true, customerId: true } });
    const order = linked && (isAdmin(user) || linked.ownerId === user.id) ? linked : null;

    const fields = {
      type,
      status: option(row, "status", "Trạng thái", issueStatus) as "OPEN" | "PROCESSING" | "RESOLVED" | "REJECTED" | null,
      issueDate: date(row, "issueDate", "Ngày"),
      platform: platformText ? (platformNames.get(normalizeKey(platformText)) ?? platformText) : null,
      orderCode,
      orderId: order?.id ?? null,
      customerId: order?.customerId ?? null,
      customerName: text(row, "customerName", 120),
      phone: cellPhone(row.cells.get("phone") ?? null),
      reason,
      description: text(row, "description", 2000),
      amount: count(row, "amount"),
      evidenceUrl: text(row, "evidenceUrl", 500),
      resolution: text(row, "resolution", 2000),
    };

    const existing = await db.orderIssue.findFirst({
      where: { orderCode, type, ...(isAdmin(user) ? {} : { ownerId: user.id }) },
      select: { id: true },
    });
    if (existing) {
      if (mode === "skip") return "skipped";
      await db.orderIssue.update({
        where: { id: existing.id },
        data: present({ ...fields, ownerId: text(row, "owner") ? ownerId : null }),
      });
      return "updated";
    }
    await db.orderIssue.create({
      data: {
        ...present(fields),
        type,
        orderCode,
        reason,
        issueDate: fields.issueDate ?? new Date(),
        platform: fields.platform ?? "TikTok Shop",
        ownerId,
      },
    });
    return "created";
  };
}

const IMPORTERS = { kocs: kocImporter, customers: customerImporter, issues: issueImporter };
const REVALIDATE: Record<ImportKind, [string, "layout" | "page"]> = {
  kocs: ["/koc", "layout"],
  customers: ["/customers", "layout"],
  issues: ["/orders", "layout"],
  products: ["/products", "layout"],
};

function fail(error: string): ImportState {
  return { ok: false, error, total: 0, created: 0, updated: 0, skipped: 0, failed: 0, errors: [], at: Date.now() };
}

export async function importData(kind: ImportKind, _state: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requireUser();
  if (!IMPORT_KINDS.includes(kind)) return fail("Loại dữ liệu không hợp lệ.");
  const spec = IMPORT_SPECS[kind];

  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Chọn file Excel cần nhập.");
  if (!/\.xlsx$/i.test(file.name)) return fail("Chỉ nhận file .xlsx. Nếu đang dùng .xls hoặc .csv, hãy mở bằng Excel / Google Sheets rồi lưu lại dạng .xlsx.");
  if (file.size > IMPORT_MAX_BYTES) return fail("File quá lớn (tối đa 5 MB).");
  const mode: Mode = fd.get("mode") === "update" ? "update" : "skip";

  let parsed: Awaited<ReturnType<typeof readSheet>>;
  try {
    parsed = await readSheet(await file.arrayBuffer(), headerAliases(spec), spec.maxRows);
  } catch (error) {
    if (error instanceof ImportFileError) return fail(error.message);
    return fail("Không đọc được file. Hãy kiểm tra file có đúng định dạng .xlsx không.");
  }

  const missing = spec.columns.filter((c) => c.required && !parsed.keys.has(c.key)).map((c) => c.header);
  if (missing.length) return fail(`File thiếu cột bắt buộc: ${missing.join(", ")}.`);
  if (parsed.rows.length === 0) return fail("File không có dòng dữ liệu nào bên dưới tiêu đề.");

  if (kind === "products") {
    const state = await importProducts(parsed.rows, parsed.keys, mode);
    if (state.created || state.updated) {
      revalidatePath(...REVALIDATE.products);
      revalidatePath("/koc/campaigns", "layout");
    }
    return state;
  }

  const importRow = await IMPORTERS[kind](user, mode);
  const result: ImportState = { ok: true, total: parsed.rows.length, created: 0, updated: 0, skipped: 0, failed: 0, errors: [], at: 0 };
  const errors: ImportRowError[] = [];

  for (const row of parsed.rows) {
    try {
      result[await importRow(row)]++;
    } catch (error) {
      result.failed++;
      if (errors.length < MAX_REPORTED_ERRORS) {
        const message = error instanceof RowError ? error.message : "Lỗi không xác định khi lưu dòng này.";
        if (!(error instanceof RowError)) console.error(`[import:${kind}] row ${row.row}`, error);
        errors.push({ row: row.row, message });
      }
    }
  }

  if (result.created || result.updated) revalidatePath(...REVALIDATE[kind]);
  return { ...result, errors, at: Date.now() };
}
