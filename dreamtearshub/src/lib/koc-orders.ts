import { db } from "@/lib/db";
import { syncCampaignMembers } from "@/lib/tiktok-report";
import { lookupProfile, type SocialProfile } from "@/lib/social";
import { downloadAvatar } from "@/lib/tiktok";
import { normalizePhone, stripAccents } from "@/lib/order-paste";
import type { PlatformKey } from "@/lib/platforms";

/**
 * A KOC order is the sample shipment: move the KOC's "invited" memberships in campaigns that have not ended
 * to "sample sent", stamping the send date when missing. Returns the campaign ids touched.
 */
export async function markKocSamplesSent(kocIds: number[], sentAt: Date): Promise<number[]> {
  const ids = [...new Set(kocIds)];
  if (ids.length === 0) return [];
  const members = await db.kocCampaignMember.findMany({
    where: { kocId: { in: ids }, status: "INVITED", campaign: { status: { not: "ENDED" } } },
    select: { id: true, campaignId: true },
  });
  if (members.length === 0) return [];
  const memberIds = members.map((m) => m.id);
  await db.$transaction([
    db.kocCampaignMember.updateMany({ where: { id: { in: memberIds } }, data: { status: "SAMPLE_SENT" } }),
    db.kocCampaignMember.updateMany({ where: { id: { in: memberIds }, sampleSentAt: null }, data: { sampleSentAt: sentAt } }),
  ]);
  await syncCampaignMembers({ id: { in: memberIds } });
  return [...new Set(members.map((m) => m.campaignId))];
}

export type EnsureKocOptions = {
  ownerId?: number | null;
  phone?: string | null;
  address?: string | null;
  platform?: PlatformKey;
};

/**
 * Auto-finds a KOC by handle/id (e.g. from "DREAM TEARS - ChuyenReview02").
 * If the KOC exists in the database, returns it (and updates phone/address if missing).
 * If not, fetches profile info from TikTok/social and creates a new record in Quản lý KOC.
 */
export async function ensureKocByHandle(rawHandle: string, opts?: EnsureKocOptions) {
  const trimmed = String(rawHandle ?? "").trim();
  if (!trimmed) return null;

  // Extract clean ID/handle: remove @, cut off any annotations like (áo đen) or extra whitespace
  const cleanId = trimmed.split(/[\s(;]/)[0].replace(/^@/, "").trim();
  if (!cleanId) return null;

  const platform: PlatformKey = opts?.platform ?? "TIKTOK";
  const normalizedId = cleanId.toLowerCase();
  const phone = opts?.phone ? normalizePhone(opts.phone) : null;

  // 1. Search existing KOC in DB
  let existing = await db.koc.findFirst({
    where: {
      platform,
      OR: [
        { channelId: normalizedId },
        { channelId: cleanId },
        { nickname: trimmed },
        { nickname: cleanId },
        ...(phone ? [{ phone }] : []),
      ],
    },
  });

  if (!existing) {
    // Robust in-memory scan (handles accent-free variations and case insensitivity)
    const candidates = await db.koc.findMany({
      where: { platform },
      select: { id: true, channelId: true, nickname: true, phone: true, address: true },
    });
    const key = (s: string) => stripAccents(s).toLowerCase().replace(/^@/, "").trim();
    const targetKey = key(cleanId);
    const matched = candidates.find(
      (k) =>
        key(k.channelId) === targetKey ||
        key(k.nickname) === targetKey ||
        key(k.nickname) === key(trimmed) ||
        (phone && k.phone && normalizePhone(k.phone) === phone),
    );
    if (matched) {
      existing = await db.koc.findUnique({ where: { id: matched.id } });
    }
  }

  if (existing) {
    if ((phone && !existing.phone) || (opts?.address && !existing.address)) {
      await db.koc.update({
        where: { id: existing.id },
        data: {
          phone: existing.phone ?? phone ?? null,
          address: existing.address ?? opts?.address ?? null,
        },
      });
    }
    return existing;
  }

  // 2. Lookup KOC info from social profile / TikTok
  let profile: SocialProfile | null = null;
  try {
    profile = await lookupProfile(platform, { channelId: normalizedId, profileUrl: null });
  } catch {
    // Lookup failure; fallback to basic info
  }

  // 3. Download avatar if available
  let avatarPath: string | null = null;
  if (profile?.avatarUrl) {
    try {
      avatarPath = await downloadAvatar(normalizedId, profile.avatarUrl);
    } catch {
      // Ignore avatar download error
    }
  }

  // 4. Create in DB with CONTACTED status
  try {
    const koc = await db.koc.create({
      data: {
        platform,
        channelId: profile?.channelId ?? normalizedId,
        tiktokUid: profile?.tiktokUid ?? null,
        nickname: profile?.nickname || cleanId,
        avatarPath,
        bio: profile?.bio ?? null,
        followers: profile?.followers ?? 0,
        following: profile?.following ?? 0,
        likes: profile?.likes ? BigInt(profile.likes) : BigInt(0),
        videos: profile?.videos ?? 0,
        verified: profile?.verified ?? false,
        region: profile?.region ?? null,
        lastSyncedAt: profile?.source === "profile" ? new Date() : null,
        status: "CONTACTED",
        phone: phone || null,
        address: opts?.address || null,
        ownerId: opts?.ownerId || null,
      },
    });
    return koc;
  } catch {
    return db.koc.findFirst({
      where: { platform, channelId: normalizedId },
    });
  }
}
