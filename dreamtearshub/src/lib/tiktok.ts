import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { readLimited, safeFetch } from "@/lib/safe-fetch";

export type TikTokProfile = {
  channelId: string;
  tiktokUid: string | null;
  nickname: string;
  bio: string | null;
  avatarUrl: string | null;
  followers: number;
  following: number;
  likes: number;
  videos: number;
  verified: boolean;
  region: string | null;
  source: "profile" | "oembed";
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

export const AVATAR_DIR = process.env.AVATAR_DIR || path.join(process.cwd(), "data", "avatars");

/** Accepts "@handle", "handle", profile/video URLs and vm.tiktok.com short links. */
export async function normalizeChannelId(input: string): Promise<string | null> {
  let value = input.trim();
  if (!value) return null;

  if (/^https?:\/\/(vm|vt)\.tiktok\.com\//i.test(value)) {
    try {
      const res = await safeFetch(value, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) });
      value = res.url;
    } catch {
      return null;
    }
  }

  const fromUrl = value.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
  if (fromUrl) return fromUrl[1].toLowerCase();

  value = value.replace(/^@/, "");
  return /^[A-Za-z0-9._]{2,24}$/.test(value) ? value.toLowerCase() : null;
}

export async function fetchTikTokProfile(channelId: string): Promise<TikTokProfile> {
  const profile = await fetchFromProfilePage(channelId).catch(() => null);
  if (profile) return profile;

  const oembed = await fetchFromOembed(channelId).catch(() => null);
  if (oembed) return oembed;

  throw new Error(
    "Không lấy được dữ liệu kênh. Kiểm tra lại ID kênh, hoặc TikTok đang chặn truy cập — bạn có thể nhập thông tin thủ công.",
  );
}

async function fetchFromProfilePage(channelId: string): Promise<TikTokProfile | null> {
  const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(channelId)}?lang=vi-VN`, {
    headers: {
      "user-agent": UA,
      "accept-language": "vi-VN,vi;q=0.9,en;q=0.8",
      accept: "text/html,application/xhtml+xml",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;

  const html = await res.text();
  const match = html.match(
    /<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
  );
  if (!match) return null;

  const data = JSON.parse(match[1]);
  const detail = data?.__DEFAULT_SCOPE__?.["webapp.user-detail"];
  const user = detail?.userInfo?.user;
  if (!user?.uniqueId) return null;

  const stats = detail.userInfo.statsV2 ?? detail.userInfo.stats ?? {};
  const num = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  return {
    channelId: String(user.uniqueId).toLowerCase(),
    tiktokUid: user.id ? String(user.id) : null,
    nickname: user.nickname || user.uniqueId,
    bio: user.signature || null,
    avatarUrl: user.avatarLarger || user.avatarMedium || user.avatarThumb || null,
    followers: num(stats.followerCount),
    following: num(stats.followingCount),
    likes: num(stats.heartCount ?? stats.heart),
    videos: num(stats.videoCount),
    verified: Boolean(user.verified),
    region: user.region || null,
    source: "profile",
  };
}

async function fetchFromOembed(channelId: string): Promise<TikTokProfile | null> {
  const url = `https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/@${channelId}`)}`;
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.author_name && !data?.author_unique_id) return null;

  return {
    channelId: String(data.author_unique_id || channelId).toLowerCase(),
    tiktokUid: null,
    nickname: data.author_name || channelId,
    bio: null,
    avatarUrl: data.thumbnail_url || null,
    followers: 0,
    following: 0,
    likes: 0,
    videos: 0,
    verified: false,
    region: null,
    source: "oembed",
  };
}

/** TikTok CDN avatar links expire, so keep a local copy. Returns the stored file name. */
export async function downloadAvatar(channelId: string, url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await safeFetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/^image\/(jpeg|jpg|png|webp)/i.test(type)) return null;
    const body = await readLimited(res, 5_000_000);
    if (!body?.byteLength) return null;
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const fileName = `${channelId.replace(/[^a-z0-9._]/gi, "_").slice(0, 120)}.${ext}`;
    await mkdir(AVATAR_DIR, { recursive: true });
    await writeFile(path.join(/*turbopackIgnore: true*/ AVATAR_DIR, fileName), body);
    return fileName;
  } catch {
    return null;
  }
}
