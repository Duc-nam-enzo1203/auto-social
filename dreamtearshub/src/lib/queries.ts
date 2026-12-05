import type { Prisma } from "@/generated/prisma/client";
import { ownerScope, type CurrentUser } from "@/lib/auth";
import { addDays, parseDateInput } from "@/lib/format";
import { tierRange } from "@/lib/labels";

export type SearchParams = Record<string, string | string[] | undefined>;

export function param(sp: SearchParams, key: string) {
  const value = sp[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export function intParam(sp: SearchParams, key: string) {
  const n = Number.parseInt(param(sp, key), 10);
  return Number.isFinite(n) ? n : undefined;
}

export function pageParam(sp: SearchParams) {
  return Math.max(1, intParam(sp, "page") ?? 1);
}

export const PAGE_SIZE = 25;

function dateRange(sp: SearchParams, field: string) {
  const from = parseDateInput(param(sp, "from"));
  const to = parseDateInput(param(sp, "to"));
  if (!from && !to) return {};
  return {
    [field]: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lt: addDays(to, 1) } : {}),
    },
  };
}

export function kocWhere(sp: SearchParams): Prisma.KocWhereInput {
  const q = param(sp, "q");
  const category = intParam(sp, "category");
  const level = intParam(sp, "level");
  const platform = param(sp, "platform");
  const status = param(sp, "status");
  const tier = param(sp, "tier");
  const campaign = intParam(sp, "campaign");
  const range = tier ? tierRange(tier) : null;

  return {
    ...(q
      ? {
          OR: [
            { nickname: { contains: q } },
            { channelId: { contains: q.replace(/^@/, "").toLowerCase() } },
            { phone: { contains: q } },
          ],
        }
      : {}),
    ...(category ? { categoryId: category } : {}),
    ...(level ? { levelId: level } : {}),
    ...(platform ? { platform } : {}),
    ...(status ? { status: status as Prisma.EnumKocStatusFilter["equals"] } : {}),
    ...(range ? { followers: range } : {}),
    ...(campaign ? { memberships: { some: { campaignId: campaign } } } : {}),
  };
}

export const orderKindFilters: Record<string, { label: string; where: Prisma.OrderWhereInput }> = {
  SALE: { label: "Đơn bán", where: { isExchange: false, isKoc: false } },
  NO_EXCHANGE: { label: "Không gồm đổi trả", where: { isExchange: false } },
  EXCHANGE: { label: "Đổi trả", where: { isExchange: true } },
  KOC: { label: "Gửi KOC", where: { isKoc: true } },
};

export function orderWhere(user: CurrentUser, sp: SearchParams): Prisma.OrderWhereInput {
  const q = param(sp, "q");
  const status = param(sp, "status");
  const channel = param(sp, "channel");
  const koc = intParam(sp, "koc");
  const kind = orderKindFilters[param(sp, "kind")]?.where ?? {};

  return {
    ...kind,
    ...ownerScope(user, intParam(sp, "owner")),
    ...dateRange(sp, "orderDate"),
    ...(q
      ? {
          OR: [
            { code: { contains: q } },
            { customerName: { contains: q } },
            { phone: { contains: q } },
            { koc: { OR: [{ channelId: { contains: q } }, { nickname: { contains: q } }] } },
          ],
        }
      : {}),
    ...(status ? { status: status as Prisma.EnumOrderStatusFilter["equals"] } : {}),
    ...(channel ? { channel } : {}),
    ...(koc ? { kocId: koc } : {}),
  };
}

export function customerWhere(user: CurrentUser, sp: SearchParams): Prisma.CustomerWhereInput {
  const q = param(sp, "q");
  const type = param(sp, "type");
  return {
    ...ownerScope(user, intParam(sp, "owner")),
    ...(q
      ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }] }
      : {}),
    ...(type ? { type: type as Prisma.EnumCustomerTypeFilter["equals"] } : {}),
  };
}

export function issueWhere(user: CurrentUser, sp: SearchParams): Prisma.OrderIssueWhereInput {
  const q = param(sp, "q");
  const type = param(sp, "type");
  const status = param(sp, "status");
  return {
    ...ownerScope(user, intParam(sp, "owner")),
    ...dateRange(sp, "issueDate"),
    ...(q
      ? {
          OR: [{ orderCode: { contains: q } }, { customerName: { contains: q } }, { phone: { contains: q } }],
        }
      : {}),
    ...(type ? { type: type as Prisma.EnumIssueTypeFilter["equals"] } : {}),
    ...(status ? { status: status as Prisma.EnumIssueStatusFilter["equals"] } : {}),
  };
}

export function toQueryString(sp: SearchParams, overrides: Record<string, string | number | undefined> = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    const v = Array.isArray(value) ? value[0] : value;
    if (v) params.set(key, v);
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined || value === "") params.delete(key);
    else params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}
