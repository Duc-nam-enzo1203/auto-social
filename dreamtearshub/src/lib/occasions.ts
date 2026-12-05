import { db } from "@/lib/db";
import { addDays, formatDate, startOfDay, toDateInput } from "@/lib/format";
import type { CurrentUser } from "@/lib/auth";
import { ownerScope } from "@/lib/auth";
import { kocHandle } from "@/lib/platforms";

export type UpcomingItem = {
  key: string;
  date: Date;
  daysLeft: number;
  kind: "BIRTHDAY" | "HOLIDAY" | "SALE";
  audience: "KOC" | "CUSTOMER";
  title: string;
  offer: string | null;
  link: string;
  avatarPath?: string | null;
};

/** Next date (today or later) a yearly or one-off event falls on. */
export function nextOccurrence(month: number, day: number, year: number | null, from: Date): Date | null {
  const today = startOfDay(from);
  if (year) {
    const date = new Date(year, month - 1, day);
    return date >= today ? date : null;
  }
  let date = new Date(today.getFullYear(), month - 1, day);
  if (date < today) date = new Date(today.getFullYear() + 1, month - 1, day);
  return date;
}

export function nextBirthday(birthday: Date, from: Date) {
  return nextOccurrence(birthday.getMonth() + 1, birthday.getDate(), null, from)!;
}

function daysBetween(from: Date, to: Date) {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);
}

/** Everything coming up for this viewer within `withinDays`, for dashboards and lists. */
export async function getUpcoming(user: CurrentUser, withinDays = 30, audience?: "KOC" | "CUSTOMER") {
  const today = startOfDay(new Date());
  const limit = addDays(today, withinDays);
  const items: UpcomingItem[] = [];

  const rules = await db.occasion.findMany({
    where: { active: true, ...(audience ? { audience } : {}) },
  });
  const birthdayOffer = (aud: "KOC" | "CUSTOMER") =>
    rules.find((r) => r.type === "BIRTHDAY" && r.audience === aud)?.offer ?? null;

  for (const rule of rules) {
    if (rule.type === "BIRTHDAY" || !rule.month || !rule.day) continue;
    const date = nextOccurrence(rule.month, rule.day, rule.year, today);
    if (!date || date > limit) continue;
    items.push({
      key: `occ-${rule.id}-${toDateInput(date)}`,
      date,
      daysLeft: daysBetween(today, date),
      kind: rule.type,
      audience: rule.audience,
      title: rule.name,
      offer: rule.offer,
      link: rule.audience === "KOC" ? "/koc/settings" : "/customers/settings",
    });
  }

  if (!audience || audience === "KOC") {
    const kocs = await db.koc.findMany({
      where: { birthday: { not: null } },
      select: { id: true, nickname: true, channelId: true, platform: true, birthday: true, avatarPath: true },
    });
    for (const koc of kocs) {
      const date = nextBirthday(koc.birthday!, today);
      if (date > limit) continue;
      items.push({
        key: `bd-koc-${koc.id}`,
        date,
        daysLeft: daysBetween(today, date),
        kind: "BIRTHDAY",
        audience: "KOC",
        title: `${koc.nickname} (${kocHandle(koc)})`,
        offer: birthdayOffer("KOC"),
        link: `/koc/${koc.id}`,
        avatarPath: koc.avatarPath ? `/api/avatar/${koc.id}` : null,
      });
    }
  }

  if (!audience || audience === "CUSTOMER") {
    const customers = await db.customer.findMany({
      where: { birthday: { not: null }, ...ownerScope(user) },
      select: { id: true, name: true, birthday: true },
    });
    for (const customer of customers) {
      const date = nextBirthday(customer.birthday!, today);
      if (date > limit) continue;
      items.push({
        key: `bd-cus-${customer.id}`,
        date,
        daysLeft: daysBetween(today, date),
        kind: "BIRTHDAY",
        audience: "CUSTOMER",
        title: customer.name,
        offer: birthdayOffer("CUSTOMER"),
        link: `/customers/${customer.id}`,
      });
    }
  }

  return items.sort((a, b) => a.date.getTime() - b.date.getTime());
}

export function describeDaysLeft(days: number) {
  if (days === 0) return "Hôm nay";
  if (days === 1) return "Ngày mai";
  return `Còn ${days} ngày`;
}

export function occasionDateLabel(rule: { month: number | null; day: number | null; year: number | null }) {
  if (!rule.month || !rule.day) return "Theo ngày sinh";
  const base = `${String(rule.day).padStart(2, "0")}/${String(rule.month).padStart(2, "0")}`;
  return rule.year ? formatDate(new Date(rule.year, rule.month - 1, rule.day)) : `${base} hằng năm`;
}
