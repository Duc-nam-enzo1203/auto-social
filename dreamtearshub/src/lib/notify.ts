import { db } from "@/lib/db";
import { addDays, formatDate, formatVnd, startOfDay, toDateInput } from "@/lib/format";
import { getSettings, saveSettings, smtpConfigured } from "@/lib/settings";
import { escapeHtml, sendMail } from "@/lib/mailer";
import { campaignActiveOn, evaluateCampaign } from "@/lib/customer-campaigns";
import { nextBirthday, nextOccurrence, describeDaysLeft } from "@/lib/occasions";
import { kocSubtitle } from "@/lib/platforms";

type Draft = {
  userId: number;
  refKey: string;
  kind: string;
  title: string;
  body: string;
  link: string;
  eventDate: Date | null;
};

let running: Promise<number> | null = null;

/** Runs the scan at most once per calendar day; safe to call on every request. */
export async function ensureDailyScan() {
  const today = toDateInput(new Date());
  const settings = await getSettings();
  if (settings.lastScanDate === today) return 0;
  if (!running) {
    running = (async () => {
      await saveSettings({ lastScanDate: today });
      return runScan();
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

export async function runScan({ sendEmails = true } = {}) {
  const today = startOfDay(new Date());
  const users = await db.user.findMany({ where: { active: true }, select: { id: true, role: true } });
  const everyone = users.map((u) => u.id);
  const admins = users.filter((u) => u.role === "ADMIN").map((u) => u.id);
  const drafts: Draft[] = [];

  const rules = await db.occasion.findMany({ where: { active: true } });

  for (const rule of rules) {
    const windowEnd = addDays(today, rule.daysBefore);

    if (rule.type === "BIRTHDAY") {
      if (rule.audience === "KOC") {
        const kocs = await db.koc.findMany({
          where: { birthday: { not: null } },
          select: { id: true, nickname: true, channelId: true, platform: true, birthday: true, ownerId: true },
        });
        for (const koc of kocs) {
          const date = nextBirthday(koc.birthday!, today);
          if (date > windowEnd) continue;
          const recipients = koc.ownerId ? [koc.ownerId] : everyone;
          for (const userId of recipients) {
            drafts.push({
              userId,
              refKey: `bd:koc:${koc.id}:${date.getFullYear()}`,
              kind: "BIRTHDAY",
              title: `Sinh nhật KOC ${koc.nickname} — ${describeDaysLeft(daysLeft(today, date)).toLowerCase()}`,
              body: `${kocSubtitle(koc)} sinh nhật ngày ${formatDate(date)}. Ưu đãi: ${rule.offer}`,
              link: `/koc/${koc.id}`,
              eventDate: date,
            });
          }
        }
      } else {
        const customers = await db.customer.findMany({
          where: { birthday: { not: null } },
          select: { id: true, name: true, birthday: true, ownerId: true },
        });
        for (const customer of customers) {
          const date = nextBirthday(customer.birthday!, today);
          if (date > windowEnd) continue;
          drafts.push({
            userId: customer.ownerId,
            refKey: `bd:cus:${customer.id}:${date.getFullYear()}`,
            kind: "BIRTHDAY",
            title: `Sinh nhật khách ${customer.name} — ${describeDaysLeft(daysLeft(today, date)).toLowerCase()}`,
            body: `Ngày ${formatDate(date)}. Ưu đãi: ${rule.offer}`,
            link: `/customers/${customer.id}`,
            eventDate: date,
          });
        }
      }
      continue;
    }

    if (!rule.month || !rule.day) continue;
    const date = nextOccurrence(rule.month, rule.day, rule.year, today);
    if (!date || date > windowEnd) continue;
    const who = rule.audience === "KOC" ? "KOC" : "khách hàng";
    for (const userId of everyone) {
      drafts.push({
        userId,
        refKey: `occ:${rule.id}:${toDateInput(date)}`,
        kind: rule.type,
        title: `${rule.name} (${formatDate(date)}) — ${describeDaysLeft(daysLeft(today, date)).toLowerCase()}`,
        body: `Ưu đãi cho ${who}: ${rule.offer}`,
        link: rule.audience === "KOC" ? "/koc" : "/customers",
        eventDate: date,
      });
    }
  }

  const campaigns = await db.customerCampaign.findMany({ where: { active: true } });
  const monthKey = toDateInput(today).slice(0, 7);
  for (const campaign of campaigns) {
    if (!campaignActiveOn(campaign, today)) continue;
    const results = await evaluateCampaign(campaign, today);
    const qualified = results.filter((r) => r.qualified);
    if (qualified.length === 0) continue;
    const owners = await db.customer.findMany({
      where: { id: { in: qualified.map((q) => q.customerId) } },
      select: { id: true, ownerId: true },
    });
    const ownerOf = new Map(owners.map((o) => [o.id, o.ownerId]));
    for (const q of qualified) {
      const recipients = new Set([ownerOf.get(q.customerId)!, ...admins]);
      for (const userId of recipients) {
        drafts.push({
          userId,
          refKey: `cc:${campaign.id}:${q.customerId}:${campaign.metric === "TOTAL_REVENUE" ? "all" : monthKey}`,
          kind: "CAMPAIGN",
          title: `${q.name} đạt chiến dịch "${campaign.name}"`,
          body: `${campaign.metric === "MONTHLY_ORDERS" ? `${q.orders} đơn` : formatVnd(q.revenue)} — Thưởng: ${campaign.reward}`,
          link: `/customers/campaigns?id=${campaign.id}`,
          eventDate: null,
        });
      }
    }
  }

  const created = [];
  for (const draft of drafts) {
    const exists = await db.notification.findUnique({
      where: { userId_refKey: { userId: draft.userId, refKey: draft.refKey } },
      select: { id: true },
    });
    if (exists) continue;
    created.push(await db.notification.create({ data: draft }));
  }

  if (sendEmails && created.length > 0) await emailDigests(created.map((n) => n.id));
  return created.length;
}

function daysLeft(from: Date, to: Date) {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);
}

async function emailDigests(notificationIds: number[]) {
  const settings = await getSettings();
  if (!smtpConfigured(settings)) return;

  const notifications = await db.notification.findMany({
    where: { id: { in: notificationIds }, emailedAt: null, user: { email: { not: null }, active: true } },
    include: { user: { select: { email: true, name: true } } },
    orderBy: { eventDate: "asc" },
  });

  const byUser = new Map<string, typeof notifications>();
  for (const n of notifications) {
    const email = n.user.email!;
    byUser.set(email, [...(byUser.get(email) ?? []), n]);
  }

  for (const [email, list] of byUser) {
    const rows = list
      .map(
        (n) =>
          `<li style="margin:0 0 12px"><strong>${escapeHtml(n.title)}</strong><br><span style="color:#707070">${escapeHtml(n.body)}</span></li>`,
      )
      .join("");
    const html = `<div style="font-family:Arial,sans-serif;color:#141414"><p>Chào ${escapeHtml(list[0].user.name)},</p><p>Bạn có ${list.length} nhắc việc mới từ ${escapeHtml(settings.appName)}:</p><ul style="padding-left:18px">${rows}</ul></div>`;
    try {
      await sendMail(email, `[${settings.appName}] ${list.length} nhắc việc mới`, html, settings);
      await db.notification.updateMany({
        where: { id: { in: list.map((n) => n.id) } },
        data: { emailedAt: new Date() },
      });
    } catch (error) {
      console.error("[notify] email failed", email, error);
    }
  }
}
