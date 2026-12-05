export type PlatformKey = "TIKTOK" | "YOUTUBE" | "INSTAGRAM" | "FACEBOOK" | "THREADS" | "SHOPEE" | "OTHER";

type Platform = {
  label: string;
  /** Handles are shown as "@id" on these platforms. */
  at: boolean;
  url: ((id: string) => string) | null;
  placeholder: string;
  hint: string;
};

export const PLATFORMS: Record<PlatformKey, Platform> = {
  TIKTOK: {
    label: "TikTok",
    at: true,
    url: (id) => `https://www.tiktok.com/@${id}`,
    placeholder: "@tenkenh hoặc https://www.tiktok.com/@tenkenh",
    hint: "Tự lấy tên, avatar, follower, lượt thích và số video.",
  },
  YOUTUBE: {
    label: "YouTube",
    at: true,
    url: (id) => `https://www.youtube.com/@${id}`,
    placeholder: "@tenkenh hoặc https://www.youtube.com/@tenkenh",
    hint: "Tự lấy tên, avatar, số người đăng ký và số video nếu kênh công khai.",
  },
  INSTAGRAM: {
    label: "Instagram",
    at: true,
    url: (id) => `https://www.instagram.com/${id}/`,
    placeholder: "tentaikhoan hoặc https://www.instagram.com/tentaikhoan",
    hint: "Instagram thường chặn truy cập, app thử lấy tên, avatar, follower; không được thì nhập tay.",
  },
  FACEBOOK: {
    label: "Facebook",
    at: false,
    url: (id) => `https://www.facebook.com/${id}`,
    placeholder: "Link trang / profile Facebook",
    hint: "Facebook hầu như không công khai số liệu, app thử lấy tên và ảnh; phần còn lại nhập tay.",
  },
  THREADS: {
    label: "Threads",
    at: true,
    url: (id) => `https://www.threads.net/@${id}`,
    placeholder: "@tentaikhoan hoặc https://www.threads.net/@tentaikhoan",
    hint: "App thử lấy tên, avatar, follower nếu trang công khai.",
  },
  SHOPEE: {
    label: "Shopee",
    at: false,
    url: (id) => `https://shopee.vn/${id}`,
    placeholder: "Link shop / trang Shopee Live, Shopee Video",
    hint: "Shopee không công khai số liệu, nhập tay sau khi điền link.",
  },
  OTHER: {
    label: "Khác",
    at: false,
    url: null,
    placeholder: "Link trang cá nhân (Zalo, Lemon8, blog…)",
    hint: "App thử đọc tên và ảnh từ link; số liệu nhập tay.",
  },
};

export const PLATFORM_KEYS = Object.keys(PLATFORMS) as PlatformKey[];

export function platformOf(value: string | null | undefined): PlatformKey {
  return value && value in PLATFORMS ? (value as PlatformKey) : "TIKTOK";
}

export function kocHandle(koc: { platform: string; channelId: string }) {
  return PLATFORMS[platformOf(koc.platform)].at ? `@${koc.channelId}` : koc.channelId;
}

export function kocProfileUrl(koc: { platform: string; channelId: string; profileUrl?: string | null }) {
  if (koc.profileUrl) return koc.profileUrl;
  const build = PLATFORMS[platformOf(koc.platform)].url;
  return build ? build(koc.channelId) : null;
}

/** "TikTok · @id" for lists. */
export function kocSubtitle(koc: { platform: string; channelId: string }) {
  return `${PLATFORMS[platformOf(koc.platform)].label} · ${kocHandle(koc)}`;
}
