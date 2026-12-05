import { Readable, Transform } from "node:stream";
import ExcelJS from "exceljs";
import type { MemberStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { cellNumber, cellText, normalizeKey, type CellValue } from "@/lib/import/read";

export const REPORT_MAX_BYTES = 60 * 1024 * 1024;

export class ReportError extends Error {}

const VN_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 86400_000;

/** Start of the Vietnam calendar day containing `date`, regardless of the server time zone. */
export function vnDayStart(date: Date) {
  return new Date(Math.floor((date.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

function vnDate(y: string, m: string, d: string, time = "00:00:00") {
  const date = new Date(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T${time}+07:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

const COLUMNS = {
  handle: ["Tên nhà sáng tạo", "Creator name", "Creator username"],
  creatorId: ["ID nhà sáng tạo", "Creator ID"],
  caption: ["Thông tin video", "Video info"],
  videoId: ["ID video", "Video ID"],
  postedAt: ["Thời gian", "Time", "Post time"],
  products: ["Sản phẩm", "Products"],
  views: ["VV", "Video views"],
  productClicks: ["Lượt nhấp sản phẩm", "Product clicks"],
  orders: ["Đơn hàng SKU đã ghi nhận", "Attributed SKU orders"],
  itemsSold: ["Số món bán ra ghi nhận vào video", "Attributed items sold"],
  gmv: ["GMV đến từ video (₫)", "GMV đến từ video", "Attributed GMV"],
} as const;

type ColumnKey = keyof typeof COLUMNS;
const REQUIRED: ColumnKey[] = ["handle", "videoId", "postedAt", "products", "gmv"];

const ALIASES = new Map<string, ColumnKey>(
  (Object.entries(COLUMNS) as [ColumnKey, readonly string[]][]).flatMap(([key, names]) => names.map((n) => [normalizeKey(n), key] as const)),
);

export type ReportProduct = { id: string; name: string };

export type ReportRow = {
  handle: string;
  creatorId: string | null;
  videoId: string;
  caption: string | null;
  postedAt: Date;
  productIds: string[];
  views: number;
  productClicks: number;
  orders: number;
  itemsSold: number;
  gmv: number;
};

export type ParsedReport = {
  periodStart: Date;
  periodEnd: Date;
  total: number;
  rows: ReportRow[];
  products: Map<string, string>;
};

/**
 * "Tên A(1733105543634256968),Tên, B (x)(1731548135354565704)" → [{id, name}, …]. Names may contain commas and
 * parentheses. Returns null unless the whole text is such a list, so captions are never mistaken for products.
 */
export function parseProducts(value: string): ReportProduct[] | null {
  const out: ReportProduct[] = [];
  let end = 0;
  for (const match of value.matchAll(/([\s\S]*?)\((\d{10,})\)(?:,|$)/g)) {
    if (match.index !== end) return null;
    end = match.index + match[0].length;
    out.push({ id: match[2], name: match[1].trim().slice(0, 300) || match[2] });
  }
  return out.length && end === value.length ? out : null;
}

function parsePostedAt(value: string) {
  const m = value.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const time = `${(m[4] ?? "0").padStart(2, "0")}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
  return vnDate(m[1], m[2], m[3], time);
}

function limitBytes(max: number) {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      seen += chunk.length;
      if (seen > max) done(new ReportError(`File vượt quá ${Math.round(max / 1024 / 1024)} MB.`));
      else done(null, chunk);
    },
  });
}

const MAX_TEXT = 300;

/**
 * V8 substrings keep their parent alive, and cell text is cut from whole XML chunks.
 * Anything kept past the current row must be copied or the entire unzipped sheet stays in memory.
 */
const own = (s: string) => (s.length < 13 ? s : (JSON.parse(JSON.stringify(s)) as string));

type SharedString = string | string[];
type ReaderEvent = { eventType: string; value: unknown } | { index: number; text: CellValue };

/**
 * Streams a Seller Center "Video Performance List" export. Only rows accepted by `keep`
 * are materialised; the product catalogue is collected from every row.
 * Shared strings are compacted as they arrive (product lists become ID arrays, long text is cut)
 * because the full string table of a 40k-row export takes hundreds of MB.
 * TikTok sometimes repeats a video row verbatim, so rows are keyed by video ID.
 */
export async function parseVideoReport(input: Readable, keep: (handle: string, creatorId: string | null) => boolean): Promise<ParsedReport> {
  const source = input.pipe(limitBytes(REPORT_MAX_BYTES));
  input.on("error", (error) => source.destroy(error));
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(source, {
    worksheets: "emit",
    sharedStrings: "emit",
    hyperlinks: "ignore",
    styles: "ignore",
    entries: "ignore",
  });

  let periodStart: Date | null = null;
  let periodEnd: Date | null = null;
  let columns: Map<ColumnKey, number> | null = null;
  const seen = new Set<string>();
  const rows = new Map<string, ReportRow>();
  const products = new Map<string, string>();
  const strings: SharedString[] = [];

  const productIds = (text: string) => {
    const list = parseProducts(text);
    if (!list) return null;
    return list.map((p) => {
      if (!products.has(p.id)) products.set(own(p.id), own(p.name));
      return p.id;
    });
  };
  const resolve = (value: CellValue): CellValue | string[] =>
    value && typeof value === "object" && "sharedString" in value ? strings[(value as { sharedString: number }).sharedString] : value;
  const text = (value: CellValue | string[]) => (Array.isArray(value) ? "" : cellText(value));

  let sheetDone = false;
  for await (const event of reader.parse() as unknown as AsyncIterable<ReaderEvent>) {
    if ("index" in event) {
      const value = cellText(event.text);
      strings[event.index] = productIds(value)?.map(own) ?? own(value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) : value);
      continue;
    }
    if (event.eventType !== "worksheet" || sheetDone) continue;
    sheetDone = true;
    const sheet = event.value as ExcelJS.stream.xlsx.WorksheetReader;

    for await (const row of sheet) {
      const values = (row.values as CellValue[]).map(resolve);
      if (!columns) {
        const texts = values.map(text);
        if (!periodStart) {
          const period = texts.join(" ").match(/(\d{4})-(\d{2})-(\d{2})\s*~\s*(\d{4})-(\d{2})-(\d{2})/);
          if (period) {
            periodStart = vnDate(period[1], period[2], period[3]);
            periodEnd = vnDate(period[4], period[5], period[6]);
          }
        }
        const found = new Map<ColumnKey, number>();
        texts.forEach((text, index) => {
          const key = text ? ALIASES.get(normalizeKey(text)) : undefined;
          if (key && !found.has(key)) found.set(key, index);
        });
        if (found.has("videoId")) {
          const missing = REQUIRED.filter((k) => !found.has(k));
          if (missing.length) throw new ReportError(`File thiếu cột: ${missing.map((k) => COLUMNS[k][0]).join(", ")}.`);
          columns = found;
        } else if (row.number > 10) {
          throw new ReportError("Không thấy dòng tiêu đề có cột “ID video”. Hãy xuất đúng báo cáo Video ở Seller Center.");
        }
        continue;
      }

      const get = (key: ColumnKey) => {
        const index = columns!.get(key);
        return index === undefined ? null : values[index];
      };
      const num = (key: ColumnKey) => {
        const value = get(key);
        return Array.isArray(value) ? 0 : (cellNumber(value) ?? 0);
      };
      const videoId = text(get("videoId")).replace(/\D/g, "");
      if (!videoId) continue;
      if (!seen.has(videoId)) seen.add(own(videoId));

      const productCell = get("products");
      const ids = Array.isArray(productCell) ? productCell : (productIds(text(productCell)) ?? []);

      const handle = text(get("handle")).replace(/^@/, "").toLowerCase();
      const creatorId = text(get("creatorId")).replace(/\D/g, "") || null;
      if (!handle || !keep(handle, creatorId)) continue;
      const postedAt = parsePostedAt(text(get("postedAt")));
      if (!postedAt) continue;

      rows.set(own(videoId), {
        handle: own(handle),
        creatorId: creatorId && own(creatorId),
        videoId: own(videoId),
        caption: own(text(get("caption")).slice(0, MAX_TEXT)) || null,
        postedAt,
        productIds: ids.map(own),
        views: num("views"),
        productClicks: num("productClicks"),
        orders: num("orders"),
        itemsSold: num("itemsSold"),
        gmv: num("gmv"),
      });
    }
  }

  if (!columns) throw new ReportError("File không có dữ liệu video.");
  if (!periodStart || !periodEnd) throw new ReportError("Không đọc được “Phạm vi ngày” ở dòng đầu file. Hãy giữ nguyên file xuất từ Seller Center.");
  if (periodEnd < periodStart) throw new ReportError("Phạm vi ngày trong file không hợp lệ.");
  return { periodStart, periodEnd, total: seen.size, rows: [...rows.values()], products };
}

export type ReportResult = {
  periodStart: string;
  periodEnd: string;
  total: number;
  kocs: number;
  videos: number;
  products: number;
  members: number;
  replaced: number;
};

/** Saves one parsed report. Stats of the same video in overlapping periods are replaced, so re-importing is safe. */
export async function importVideoReport(input: Readable, userId: number): Promise<ReportResult> {
  const kocs = await db.koc.findMany({ where: { platform: "TIKTOK" }, select: { id: true, channelId: true, tiktokUid: true } });
  const byHandle = new Map(kocs.map((k) => [k.channelId.toLowerCase(), k]));
  const byUid = new Map(kocs.filter((k) => k.tiktokUid).map((k) => [k.tiktokUid!, k]));
  const kocOf = (handle: string, creatorId: string | null) => (creatorId ? byUid.get(creatorId) : undefined) ?? byHandle.get(handle);

  const report = await parseVideoReport(input, (handle, creatorId) => Boolean(kocOf(handle, creatorId)));
  const { periodStart, periodEnd } = report;

  const productOps = [...report.products].map(([id, name]) =>
    db.tiktokProduct.upsert({ where: { id }, create: { id, name }, update: { name } }),
  );
  for (let i = 0; i < productOps.length; i += 200) await db.$transaction(productOps.slice(i, i + 200));

  const matchedKocs = new Set<number>();
  const uidUpdates = new Map<number, string>();
  let replaced = 0;

  for (let i = 0; i < report.rows.length; i += 100) {
    const ops = report.rows.slice(i, i + 100).flatMap((row) => {
      const koc = kocOf(row.handle, row.creatorId)!;
      matchedKocs.add(koc.id);
      if (row.creatorId && !koc.tiktokUid) uidUpdates.set(koc.id, row.creatorId);

      const productIds = row.productIds.length ? `,${row.productIds.join(",")},` : "";
      const video = { kocId: koc.id, caption: row.caption, postedAt: row.postedAt, productIds };
      const { views, productClicks, orders, itemsSold, gmv } = row;
      return [
        db.kocVideo.upsert({ where: { id: row.videoId }, create: { id: row.videoId, ...video }, update: video }),
        db.kocVideoStat.deleteMany({ where: { videoId: row.videoId, periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } } }),
        db.kocVideoStat.create({ data: { videoId: row.videoId, periodStart, periodEnd, views, productClicks, orders, itemsSold, gmv } }),
      ];
    });
    const results = await db.$transaction(ops);
    for (let j = 1; j < results.length; j += 3) replaced += (results[j] as Prisma.BatchPayload).count;
  }

  for (const [id, tiktokUid] of uidUpdates) {
    await db.koc.update({ where: { id }, data: { tiktokUid } }).catch(() => undefined);
  }

  await db.tiktokReportImport.create({
    data: { periodStart, periodEnd, rows: report.total, videos: report.rows.length, kocs: matchedKocs.size, userId },
  });

  const members = matchedKocs.size ? await syncCampaignMembers({ kocId: { in: [...matchedKocs] } }) : 0;

  return {
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    total: report.total,
    kocs: matchedKocs.size,
    videos: report.rows.length,
    products: report.products.size,
    members,
    replaced,
  };
}

export function tiktokVideoUrl(handle: string, videoId: string) {
  return `https://www.tiktok.com/@${handle}/video/${videoId}`;
}

const POSTED_FROM: MemberStatus[] = ["INVITED", "SAMPLE_SENT"];

/**
 * Recomputes video totals for campaign members from stored report data.
 * A video counts when it was posted on/after the day the sample was sent and carries one of the
 * campaign's TikTok products (any product when the campaign has none selected).
 */
export async function syncCampaignMembers(where: Prisma.KocCampaignMemberWhereInput): Promise<number> {
  const members = await db.kocCampaignMember.findMany({
    where,
    select: {
      id: true,
      kocId: true,
      status: true,
      sampleSentAt: true,
      createdAt: true,
      videoUrl: true,
      syncedAt: true,
      koc: { select: { channelId: true, platform: true } },
      campaign: { select: { startDate: true, tiktokProducts: { select: { productId: true } } } },
    },
  });
  const tiktokMembers = members.filter((m) => m.koc.platform === "TIKTOK");
  if (tiktokMembers.length === 0) return 0;

  const videos = await db.kocVideo.findMany({
    where: { kocId: { in: [...new Set(tiktokMembers.map((m) => m.kocId))] } },
    select: { id: true, kocId: true, postedAt: true, productIds: true, stats: { select: { views: true, orders: true, gmv: true } } },
  });
  const videosByKoc = new Map<number, typeof videos>();
  for (const v of videos) videosByKoc.set(v.kocId, [...(videosByKoc.get(v.kocId) ?? []), v]);

  const now = new Date();
  let updated = 0;
  for (const m of tiktokMembers) {
    const since = vnDayStart(m.sampleSentAt ?? m.campaign.startDate ?? m.createdAt);
    const wanted = m.campaign.tiktokProducts.map((p) => `,${p.productId},`);
    const matched = (videosByKoc.get(m.kocId) ?? [])
      .filter((v) => v.postedAt >= since && v.productIds && (wanted.length === 0 || wanted.some((p) => v.productIds.includes(p))))
      .map((v) => ({
        ...v,
        views: v.stats.reduce((s, x) => s + x.views, 0),
        orders: v.stats.reduce((s, x) => s + x.orders, 0),
        gmv: v.stats.reduce((s, x) => s + x.gmv, 0),
      }));
    if (matched.length === 0 && !m.syncedAt) continue;

    const best = [...matched].sort((a, b) => b.gmv - a.gmv || b.views - a.views)[0];
    await db.kocCampaignMember.update({
      where: { id: m.id },
      data: {
        videoCount: matched.length,
        views: matched.reduce((s, v) => s + v.views, 0),
        ordersCount: matched.reduce((s, v) => s + v.orders, 0),
        gmv: matched.reduce((s, v) => s + v.gmv, 0),
        syncedAt: now,
        ...(best && !m.videoUrl ? { videoUrl: tiktokVideoUrl(m.koc.channelId, best.id) } : {}),
        ...(best && POSTED_FROM.includes(m.status) ? { status: "CONTENT_POSTED" as const } : {}),
      },
    });
    updated++;
  }
  return updated;
}
