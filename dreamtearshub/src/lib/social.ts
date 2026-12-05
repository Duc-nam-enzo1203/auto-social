import { PLATFORMS, type PlatformKey } from "@/lib/platforms";
import { fetchTikTokProfile, normalizeChannelId } from "@/lib/tiktok";
import { readLimited, safeFetch } from "@/lib/safe-fetch";

export type SocialProfile = {
  platform: PlatformKey;
  channelId: string;
  profileUrl: string | null;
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
  /** "profile" when follower stats were found, "basic" when only name / avatar. */
  source: "profile" | "basic";
};

export type ChannelRef = { channelId: string; profileUrl: string | null };

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const HANDLE = /^[A-Za-z0-9._-]{1,60}$/;

function asUrl(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.hostname.includes(".") ? url : null;
  } catch {
    return null;
  }
}

/** Turns "@handle", "handle" or a profile link into a stable channel id plus the link to keep. */
export async function parseChannel(platform: PlatformKey, input: string): Promise<ChannelRef | null> {
  const value = input.trim();
  if (!value) return null;

  if (platform === "TIKTOK") {
    const channelId = await normalizeChannelId(value);
    return channelId ? { channelId, profileUrl: null } : null;
  }

  const looksLikeUrl = /^https?:\/\//i.test(value) || /^[\w-]+(\.[\w-]+)+\//.test(value);
  const url = looksLikeUrl ? asUrl(value) : null;
  const plain = value.replace(/^@/, "");

  const fromPath = (pattern: RegExp) => {
    const m = url?.pathname.match(pattern);
    return m ? m[1] : null;
  };

  switch (platform) {
    case "YOUTUBE": {
      if (url && /youtube\.com|youtu\.be/i.test(url.hostname)) {
        const handle = fromPath(/^\/@([^/?#]+)/);
        if (handle) return { channelId: decodeURIComponent(handle).toLowerCase(), profileUrl: null };
        const legacy = fromPath(/^\/(?:channel|c|user)\/([^/?#]+)/);
        if (legacy) return { channelId: legacy, profileUrl: `https://www.youtube.com${url.pathname.replace(/\/(videos|featured|shorts|streams).*$/, "")}` };
        return null;
      }
      return HANDLE.test(plain) ? { channelId: plain.toLowerCase(), profileUrl: null } : null;
    }
    case "INSTAGRAM": {
      if (url && /instagram\.com/i.test(url.hostname)) {
        const id = fromPath(/^\/([A-Za-z0-9._]+)/);
        return id && !["p", "reel", "explore", "stories"].includes(id) ? { channelId: id.toLowerCase(), profileUrl: null } : null;
      }
      return /^[A-Za-z0-9._]{1,30}$/.test(plain) ? { channelId: plain.toLowerCase(), profileUrl: null } : null;
    }
    case "THREADS": {
      if (url && /threads\.(net|com)/i.test(url.hostname)) {
        const id = fromPath(/^\/@([A-Za-z0-9._]+)/);
        return id ? { channelId: id.toLowerCase(), profileUrl: null } : null;
      }
      return /^[A-Za-z0-9._]{1,30}$/.test(plain) ? { channelId: plain.toLowerCase(), profileUrl: null } : null;
    }
    case "FACEBOOK": {
      if (url && /facebook\.com|fb\.com/i.test(url.hostname)) {
        const numeric = url.searchParams.get("id");
        if (numeric) return { channelId: numeric, profileUrl: `https://www.facebook.com/profile.php?id=${numeric}` };
        const id = fromPath(/^\/([^/?#]+)/);
        return id ? { channelId: decodeURIComponent(id), profileUrl: null } : null;
      }
      return HANDLE.test(plain) ? { channelId: plain, profileUrl: null } : null;
    }
    case "SHOPEE": {
      if (url && /shopee\./i.test(url.hostname)) {
        const id = url.pathname.replace(/^\/+|\/+$/g, "");
        return id ? { channelId: decodeURIComponent(id).slice(0, 100), profileUrl: url.toString() } : null;
      }
      return HANDLE.test(plain) ? { channelId: plain, profileUrl: null } : null;
    }
    default: {
      if (url) {
        const id = `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase().slice(0, 100);
        return { channelId: id, profileUrl: url.toString() };
      }
      const id = plain.toLowerCase().replace(/\s+/g, "-").slice(0, 60);
      return id ? { channelId: id, profileUrl: null } : null;
    }
  }
}

export function channelLink(platform: PlatformKey, ref: ChannelRef) {
  return ref.profileUrl ?? PLATFORMS[platform].url?.(ref.channelId) ?? null;
}

export async function lookupProfile(platform: PlatformKey, ref: ChannelRef): Promise<SocialProfile> {
  if (platform === "TIKTOK") {
    const p = await fetchTikTokProfile(ref.channelId);
    return { ...p, platform, profileUrl: null, source: p.source === "profile" ? "profile" : "basic" };
  }

  const link = channelLink(platform, ref);
  const failMessage = `${PLATFORMS[platform].label} không công khai thông tin trang này cho app đọc. Bạn nhập thủ công ở bên dưới.`;
  if (!link) throw new Error(failMessage);

  const html = await fetchHtml(link).catch(() => null);
  if (!html) throw new Error(failMessage);

  const meta = readMeta(html);
  const title = cleanTitle(platform, meta.title ?? "");
  if (!title || isBlockedTitle(title)) throw new Error(failMessage);

  const desc = meta.description ?? "";
  const followers =
    platform === "YOUTUBE"
      ? matchCount(html, /"content":"([\d.,]+\s?[KMB]?) subscribers?"/i)
      : matchCount(desc, /([\d.,]+\s?[KMB]?)\s*(?:followers|subscribers|người theo dõi|người đăng ký)/i);
  const following = matchCount(desc, /([\d.,]+\s?[KMB]?)\s*following/i);
  const videos =
    platform === "YOUTUBE"
      ? matchCount(html, /"content":"([\d.,]+\s?[KMB]?) videos?"/i)
      : matchCount(desc, /([\d.,]+\s?[KMB]?)\s*(?:videos|posts|threads|bài viết)/i);

  return {
    platform,
    channelId: ref.channelId,
    profileUrl: ref.profileUrl,
    tiktokUid: null,
    nickname: title,
    bio: platform === "YOUTUBE" || platform === "FACEBOOK" || platform === "OTHER" ? (meta.description?.slice(0, 500) ?? null) : null,
    avatarUrl: meta.image,
    followers,
    following,
    likes: 0,
    videos,
    verified: false,
    region: null,
    source: followers > 0 ? "profile" : "basic",
  };
}

async function fetchHtml(url: string) {
  const res = await safeFetch(url, {
    headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9,vi;q=0.8", accept: "text/html,application/xhtml+xml" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("html")) return null;
  const body = await readLimited(res, 4_000_000);
  return body ? new TextDecoder().decode(body) : null;
}

function decodeEntities(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

function metaContent(html: string, key: string) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i"),
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m?.[1]) return decodeEntities(m[1]);
  }
  return null;
}

function readMeta(html: string) {
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return {
    title: metaContent(html, "og:title") ?? metaContent(html, "twitter:title") ?? (titleTag ? decodeEntities(titleTag) : null),
    description: metaContent(html, "og:description") ?? metaContent(html, "description"),
    image: metaContent(html, "og:image") ?? metaContent(html, "twitter:image"),
  };
}

function cleanTitle(platform: PlatformKey, title: string) {
  let t = title;
  if (platform === "INSTAGRAM" || platform === "THREADS") t = t.replace(/\s*\(@[^)]*\).*$/, "").replace(/\s*[•|].*$/, "");
  if (platform === "YOUTUBE") t = t.replace(/\s*-\s*YouTube$/i, "");
  if (platform === "FACEBOOK") t = t.replace(/\s*\|\s*Facebook$/i, "");
  return t.trim().slice(0, 120);
}

function isBlockedTitle(title: string) {
  return /^(instagram|facebook|threads|youtube|shopee.*|log ?in.*|đăng nhập.*|error|page not found|404.*)$/i.test(title.trim());
}

function parseCompact(raw: string) {
  const s = raw.replace(/\s/g, "");
  const m = s.match(/^([\d.,]+)([KMB])?$/i);
  if (!m) return 0;
  const suffix = m[2]?.toUpperCase();
  if (!suffix) return Number(m[1].replace(/[.,]/g, "")) || 0;
  const base = Number.parseFloat(m[1].replace(/,/g, "."));
  const mult = suffix === "K" ? 1e3 : suffix === "M" ? 1e6 : 1e9;
  return Number.isFinite(base) ? Math.round(base * mult) : 0;
}

function matchCount(text: string, pattern: RegExp) {
  const m = text.match(pattern);
  return m ? parseCompact(m[1]) : 0;
}
