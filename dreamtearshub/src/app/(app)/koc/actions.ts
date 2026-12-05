"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import {
  failure,
  isUniqueError,
  money,
  oneOf,
  optDate,
  optFloat,
  optInt,
  optStr,
  str,
  success,
  type ActionState,
} from "@/lib/forms";
import { downloadAvatar, fetchTikTokProfile, normalizeChannelId } from "@/lib/tiktok";
import { lookupProfile, parseChannel, type ChannelRef, type SocialProfile } from "@/lib/social";
import { PLATFORMS, kocHandle, platformOf, type PlatformKey } from "@/lib/platforms";
import { syncCampaignMembers } from "@/lib/tiktok-report";
import { parseSamples, writeSamples } from "@/lib/member-samples";
import type { BulkResult } from "@/components/client/bulk-select";

const KOC_STATUSES = ["POTENTIAL", "CONTACTED", "ACTIVE", "PAUSED"] as const;
const CAMPAIGN_STATUSES = ["DRAFT", "RUNNING", "ENDED"] as const;
const MEMBER_STATUSES = ["INVITED", "SAMPLE_SENT", "CONTENT_POSTED", "DONE", "CANCELLED"] as const;

export type LookupResult =
  | { ok: true; profile: SocialProfile; existingId: number | null }
  | { ok: false; error: string; ref: ChannelRef | null; existingId: number | null };

function avatarKey(platform: PlatformKey, channelId: string) {
  return platform === "TIKTOK" ? channelId : `${platform.toLowerCase()}_${channelId}`;
}

function invalidChannelMessage(platform: PlatformKey) {
  return platform === "TIKTOK"
    ? "ID kênh không hợp lệ. Nhập dạng @tenkenh hoặc dán link kênh TikTok."
    : `Chưa nhận ra kênh ${PLATFORMS[platform].label}. Dán link trang cá nhân hoặc tên tài khoản.`;
}

export async function lookupKoc(platformInput: string, input: string): Promise<LookupResult> {
  await requireUser();
  const platform = platformOf(platformInput);
  const ref = await parseChannel(platform, input);
  if (!ref) return { ok: false, error: invalidChannelMessage(platform), ref: null, existingId: null };

  const existing = await db.koc.findUnique({ where: { platform_channelId: { platform, channelId: ref.channelId } }, select: { id: true } });
  try {
    const profile = await lookupProfile(platform, ref);
    return { ok: true, profile, existingId: existing?.id ?? null };
  } catch (error) {
    return { ok: false, error: (error as Error).message, ref, existingId: existing?.id ?? null };
  }
}

function invalidEmail(fd: FormData) {
  const email = optStr(fd, "email");
  return Boolean(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
}

function kocDetails(fd: FormData) {
  return {
    phone: optStr(fd, "phone"),
    email: optStr(fd, "email"),
    zalo: optStr(fd, "zalo"),
    address: optStr(fd, "address"),
    birthday: optDate(fd, "birthday"),
    notes: optStr(fd, "notes"),
    status: oneOf(str(fd, "status"), KOC_STATUSES, "POTENTIAL"),
    categoryId: optInt(fd, "categoryId"),
    levelId: optInt(fd, "levelId"),
    ownerId: optInt(fd, "ownerId"),
  };
}

export async function createKoc(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const platform = platformOf(str(fd, "platform"));
  const ref = await parseChannel(platform, str(fd, "channelId"));
  if (!ref) return failure(invalidChannelMessage(platform));
  const { channelId } = ref;
  const nickname = str(fd, "nickname");
  if (!nickname) return failure("Nhập tên hiển thị của KOC.");
  if (invalidEmail(fd)) return failure("Email không hợp lệ.");
  const handle = kocHandle({ platform, channelId });

  const avatarPath = await downloadAvatar(avatarKey(platform, channelId), optStr(fd, "avatarUrl"));
  const fetched = str(fd, "fetched") === "1";

  try {
    const koc = await db.koc.create({
      data: {
        platform,
        channelId,
        profileUrl: optStr(fd, "profileUrl") ?? ref.profileUrl,
        nickname,
        tiktokUid: optStr(fd, "tiktokUid"),
        bio: optStr(fd, "bio"),
        avatarPath,
        followers: money(fd, "followers"),
        following: money(fd, "following"),
        likes: BigInt(money(fd, "likes")),
        videos: money(fd, "videos"),
        verified: str(fd, "verified") === "1",
        region: optStr(fd, "region"),
        lastSyncedAt: fetched ? new Date() : null,
        ...kocDetails(fd),
        ownerId: optInt(fd, "ownerId") ?? user.id,
      },
    });
    const campaignId = optInt(fd, "campaignId");
    if (campaignId) await db.kocCampaignMember.create({ data: { campaignId, kocId: koc.id } });
  } catch (error) {
    if (isUniqueError(error)) return failure(`KOC ${handle} (${PLATFORMS[platform].label}) đã có trong danh sách.`);
    throw error;
  }

  revalidatePath("/koc");
  return success(`Đã thêm ${handle}.`);
}

export async function importKocs(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const lines = str(fd, "channels").split(/[\s,;]+/).filter(Boolean).slice(0, 30);
  if (lines.length === 0) return failure("Dán ít nhất một ID kênh.");
  const categoryId = optInt(fd, "categoryId");
  const levelId = optInt(fd, "levelId");
  const campaignId = optInt(fd, "campaignId");

  const added: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const line of lines) {
    const channelId = await normalizeChannelId(line);
    if (!channelId) {
      failed.push(line);
      continue;
    }
    if (await db.koc.findUnique({ where: { platform_channelId: { platform: "TIKTOK", channelId } }, select: { id: true } })) {
      skipped.push(channelId);
      continue;
    }
    try {
      const p = await fetchTikTokProfile(channelId);
      const koc = await db.koc.create({
        data: {
          channelId: p.channelId,
          nickname: p.nickname,
          tiktokUid: p.tiktokUid,
          bio: p.bio,
          avatarPath: await downloadAvatar(p.channelId, p.avatarUrl),
          followers: p.followers,
          following: p.following,
          likes: BigInt(p.likes),
          videos: p.videos,
          verified: p.verified,
          region: p.region,
          lastSyncedAt: new Date(),
          categoryId,
          levelId,
          ownerId: user.id,
        },
      });
      if (campaignId) await db.kocCampaignMember.create({ data: { campaignId, kocId: koc.id } });
      added.push(channelId);
    } catch {
      failed.push(channelId);
    }
  }

  revalidatePath("/koc");
  const parts = [`Đã thêm ${added.length} KOC`];
  if (skipped.length) parts.push(`${skipped.length} đã có sẵn`);
  if (failed.length) parts.push(`không lấy được: ${failed.join(", ")}`);
  if (added.length === 0 && failed.length > 0) return failure(parts.join(" · "));
  return success(parts.join(" · "));
}

export async function updateKoc(id: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const nickname = str(fd, "nickname");
  if (!nickname) return failure("Nhập tên hiển thị.");
  if (invalidEmail(fd)) return failure("Email không hợp lệ.");
  const profileUrl = optStr(fd, "profileUrl");
  if (profileUrl && !/^https?:\/\//i.test(profileUrl)) return failure("Link trang cá nhân phải bắt đầu bằng http:// hoặc https://");
  await db.koc.update({
    where: { id },
    data: {
      nickname,
      profileUrl,
      followers: money(fd, "followers"),
      likes: BigInt(money(fd, "likes")),
      videos: money(fd, "videos"),
      ...kocDetails(fd),
    },
  });
  revalidatePath(`/koc/${id}`);
  revalidatePath("/koc");
  return success("Đã lưu thông tin KOC.");
}

export async function refreshKoc(id: number) {
  await requireUser();
  const koc = await db.koc.findUniqueOrThrow({ where: { id } });
  const platform = platformOf(koc.platform);
  try {
    const p = await lookupProfile(platform, { channelId: koc.channelId, profileUrl: koc.profileUrl });
    const full = platform === "TIKTOK" && p.source === "profile";
    await db.koc.update({
      where: { id },
      data: {
        nickname: p.nickname,
        tiktokUid: p.tiktokUid ?? koc.tiktokUid,
        bio: p.bio ?? koc.bio,
        avatarPath: (await downloadAvatar(avatarKey(platform, koc.channelId), p.avatarUrl)) ?? koc.avatarPath,
        ...(full
          ? {
              followers: p.followers,
              following: p.following,
              likes: BigInt(p.likes),
              videos: p.videos,
              verified: p.verified,
              region: p.region,
            }
          : {
              ...(p.followers ? { followers: p.followers } : {}),
              ...(p.following ? { following: p.following } : {}),
              ...(p.videos ? { videos: p.videos } : {}),
            }),
        lastSyncedAt: new Date(),
      },
    });
  } catch (error) {
    return { error: (error as Error).message };
  }
  revalidatePath(`/koc/${id}`);
  revalidatePath("/koc");
  return { ok: true };
}

const BULK_LIMIT = 500;

function bulkIds(ids: unknown) {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, BULK_LIMIT);
}

/** Select value "" keeps the current value, "none" clears it. */
function bulkRef(fd: FormData, key: string) {
  const value = str(fd, key);
  if (!value) return undefined;
  if (value === "none") return null;
  const id = Number(value);
  return Number.isInteger(id) ? id : undefined;
}

export async function bulkUpdateKocs(rawIds: number[], fd: FormData): Promise<BulkResult> {
  const user = await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn KOC nào." };

  const status = str(fd, "status");
  const data = {
    ...(KOC_STATUSES.includes(status as (typeof KOC_STATUSES)[number]) ? { status: status as (typeof KOC_STATUSES)[number] } : {}),
    ...(bulkRef(fd, "categoryId") !== undefined ? { categoryId: bulkRef(fd, "categoryId") } : {}),
    ...(bulkRef(fd, "levelId") !== undefined ? { levelId: bulkRef(fd, "levelId") } : {}),
    ...(isAdmin(user) && bulkRef(fd, "ownerId") !== undefined ? { ownerId: bulkRef(fd, "ownerId") } : {}),
  };
  const campaignId = optInt(fd, "campaignId");
  if (Object.keys(data).length === 0 && !campaignId) return { error: "Chọn ít nhất một mục cần thay đổi." };

  const parts: string[] = [];
  if (Object.keys(data).length) {
    const { count } = await db.koc.updateMany({ where: { id: { in: ids } }, data });
    parts.push(`Đã cập nhật ${count} KOC`);
  }
  if (campaignId) {
    const campaign = await db.kocCampaign.findUnique({ where: { id: campaignId }, select: { name: true } });
    if (!campaign) return { error: "Chiến dịch không còn tồn tại." };
    const existing = await db.kocCampaignMember.findMany({ where: { campaignId, kocId: { in: ids } }, select: { kocId: true } });
    const have = new Set(existing.map((m) => m.kocId));
    const fresh = ids.filter((id) => !have.has(id));
    if (fresh.length) {
      await db.kocCampaignMember.createMany({ data: fresh.map((kocId) => ({ campaignId, kocId })) });
      await syncCampaignMembers({ campaignId, kocId: { in: fresh } });
    }
    parts.push(`thêm ${fresh.length} KOC vào “${campaign.name}”${have.size ? ` (${have.size} đã có sẵn)` : ""}`);
    revalidatePath(`/koc/campaigns/${campaignId}`);
  }

  revalidatePath("/koc");
  return { ok: `${parts.join(", ")}.` };
}

export async function bulkDeleteKocs(rawIds: number[]): Promise<BulkResult> {
  await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn KOC nào." };
  const { count } = await db.koc.deleteMany({ where: { id: { in: ids } } });
  revalidatePath("/koc");
  revalidatePath("/koc/campaigns");
  return { ok: `Đã xóa ${count} KOC.` };
}

export async function deleteKoc(id: number) {
  await requireUser();
  await db.koc.delete({ where: { id } });
  revalidatePath("/koc");
  redirect("/koc");
}

/* ---------- Campaigns ---------- */

function campaignData(fd: FormData) {
  return {
    name: str(fd, "name"),
    type: str(fd, "type") || "SAMPLE",
    description: optStr(fd, "description"),
    products: optStr(fd, "products"),
    startDate: optDate(fd, "startDate"),
    endDate: optDate(fd, "endDate"),
    status: oneOf(str(fd, "status"), CAMPAIGN_STATUSES, "DRAFT"),
    commissionRate: optFloat(fd, "commissionRate"),
    shippingFee: str(fd, "shippingFee") ? money(fd, "shippingFee") : null,
  };
}

async function campaignProductIds(fd: FormData) {
  const ids = [...new Set(fd.getAll("tiktokProductIds").map(String).filter((v) => /^\d{6,}$/.test(v)))];
  if (ids.length === 0) return [];
  const known = await db.tiktokProduct.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return known.map((p) => ({ productId: p.id }));
}

export async function createCampaign(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const data = campaignData(fd);
  if (!data.name) return failure("Nhập tên chiến dịch.");
  const tiktokProducts = await campaignProductIds(fd);
  const campaign = await db.kocCampaign.create({ data: { ...data, tiktokProducts: { create: tiktokProducts } } });
  revalidatePath("/koc/campaigns");
  redirect(`/koc/campaigns/${campaign.id}`);
}

export async function updateCampaign(id: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const data = campaignData(fd);
  if (!data.name) return failure("Nhập tên chiến dịch.");
  const tiktokProducts = await campaignProductIds(fd);
  await db.kocCampaign.update({ where: { id }, data: { ...data, tiktokProducts: { deleteMany: {}, create: tiktokProducts } } });
  await syncCampaignMembers({ campaignId: id });
  revalidatePath(`/koc/campaigns/${id}`);
  revalidatePath("/koc/campaigns");
  return success("Đã lưu chiến dịch.");
}

export async function deleteCampaign(id: number) {
  await requireUser();
  await db.kocCampaign.delete({ where: { id } });
  revalidatePath("/koc/campaigns");
  redirect("/koc/campaigns");
}

export async function addMembers(campaignId: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const ids = fd.getAll("kocIds").map(Number).filter(Number.isFinite);
  if (ids.length === 0) return failure("Chọn ít nhất một KOC.");
  const samples = await parseSamples(fd);
  const sampleProduct = optStr(fd, "sampleProduct");
  const added: number[] = [];
  for (const kocId of ids) {
    try {
      added.push((await db.kocCampaignMember.create({ data: { campaignId, kocId, sampleProduct } })).id);
    } catch (error) {
      if (!isUniqueError(error)) throw error;
    }
  }
  if (samples?.length) await writeSamples(added, samples, "replace");
  await syncCampaignMembers({ campaignId, kocId: { in: ids } });
  revalidatePath(`/koc/campaigns/${campaignId}`);
  revalidatePath("/koc");
  return success(`Đã thêm ${added.length} KOC vào chiến dịch.`);
}

export async function addKocToCampaign(kocId: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const campaignId = optInt(fd, "campaignId");
  if (!campaignId) return failure("Chọn chiến dịch.");
  try {
    await db.kocCampaignMember.create({ data: { campaignId, kocId, sampleProduct: optStr(fd, "sampleProduct") } });
  } catch (error) {
    if (isUniqueError(error)) return failure("KOC đã ở trong chiến dịch này.");
    throw error;
  }
  await syncCampaignMembers({ campaignId, kocId });
  revalidatePath(`/koc/${kocId}`);
  return success("Đã thêm vào chiến dịch.");
}

export async function updateMember(id: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const status = oneOf(str(fd, "status"), MEMBER_STATUSES, "INVITED");
  const sampleSentAt = optDate(fd, "sampleSentAt");
  const samples = await parseSamples(fd);
  const member = await db.kocCampaignMember.update({
    where: { id },
    data: {
      status,
      ...(samples ? {} : { sampleProduct: optStr(fd, "sampleProduct") }),
      sampleSentAt: sampleSentAt ?? (status === "SAMPLE_SENT" ? new Date() : null),
      trackingCode: optStr(fd, "trackingCode"),
      videoUrl: optStr(fd, "videoUrl"),
      ...(fd.has("gmv") ? { gmv: money(fd, "gmv"), ordersCount: money(fd, "ordersCount") } : {}),
      cost: money(fd, "cost"),
      note: optStr(fd, "note"),
    },
  });
  if (samples) await writeSamples([id], samples, "replace");
  await syncCampaignMembers({ id });
  revalidatePath(`/koc/campaigns/${member.campaignId}`);
  revalidatePath(`/koc/${member.kocId}`);
  return success("Đã cập nhật.");
}

export async function setMemberStatus(id: number, status: string) {
  await requireUser();
  const value = oneOf(status, MEMBER_STATUSES, "INVITED");
  const current = await db.kocCampaignMember.findUniqueOrThrow({ where: { id } });
  const member = await db.kocCampaignMember.update({
    where: { id },
    data: {
      status: value,
      ...(value === "SAMPLE_SENT" && !current.sampleSentAt ? { sampleSentAt: new Date() } : {}),
    },
  });
  if (!current.sampleSentAt && member.sampleSentAt) await syncCampaignMembers({ id });
  revalidatePath(`/koc/campaigns/${member.campaignId}`);
  revalidatePath(`/koc/${member.kocId}`);
}

export async function bulkUpdateMembers(campaignId: number, rawIds: number[], fd: FormData): Promise<BulkResult> {
  await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn KOC nào." };
  const where = { campaignId, id: { in: ids } };

  const statusValue = str(fd, "status");
  const status = MEMBER_STATUSES.includes(statusValue as (typeof MEMBER_STATUSES)[number]) ? (statusValue as (typeof MEMBER_STATUSES)[number]) : null;
  const sampleSentAt = optDate(fd, "sampleSentAt");
  const sampleMode = oneOf(str(fd, "sampleMode"), ["", "replace", "append", "clear"] as const, "");
  const samples = sampleMode === "replace" || sampleMode === "append" ? ((await parseSamples(fd)) ?? []) : [];
  if ((sampleMode === "replace" || sampleMode === "append") && samples.length === 0) return { error: "Chọn ít nhất một sản phẩm mẫu." };
  if (!status && !sampleSentAt && !sampleMode) return { error: "Chọn ít nhất một mục cần thay đổi." };

  const { count } = await db.kocCampaignMember.updateMany({
    where,
    data: {
      ...(status ? { status } : {}),
      ...(sampleSentAt ? { sampleSentAt } : {}),
    },
  });
  if (sampleMode) {
    const memberIds = (await db.kocCampaignMember.findMany({ where, select: { id: true } })).map((m) => m.id);
    await writeSamples(memberIds, samples, sampleMode === "append" ? "append" : "replace");
  }
  if (status === "SAMPLE_SENT" && !sampleSentAt) {
    await db.kocCampaignMember.updateMany({ where: { ...where, sampleSentAt: null }, data: { sampleSentAt: new Date() } });
  }
  await syncCampaignMembers(where);

  revalidatePath(`/koc/campaigns/${campaignId}`);
  revalidatePath("/koc");
  return { ok: `Đã cập nhật ${count} KOC.` };
}

export async function bulkRemoveMembers(campaignId: number, rawIds: number[]): Promise<BulkResult> {
  await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn KOC nào." };
  const { count } = await db.kocCampaignMember.deleteMany({ where: { campaignId, id: { in: ids } } });
  revalidatePath(`/koc/campaigns/${campaignId}`);
  revalidatePath("/koc");
  return { ok: `Đã gỡ ${count} KOC khỏi chiến dịch.` };
}

export async function removeMember(id: number) {
  await requireUser();
  const member = await db.kocCampaignMember.delete({ where: { id } });
  revalidatePath(`/koc/campaigns/${member.campaignId}`);
  revalidatePath(`/koc/${member.kocId}`);
}