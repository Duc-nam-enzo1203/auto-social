export type Tone = "neutral" | "ink" | "success" | "warning" | "danger" | "accent";

type LabelMap = Record<string, { label: string; tone: Tone }>;

export const kocStatus: LabelMap = {
  POTENTIAL: { label: "Tiềm năng", tone: "neutral" },
  CONTACTED: { label: "Đã liên hệ", tone: "warning" },
  ACTIVE: { label: "Đang hợp tác", tone: "success" },
  PAUSED: { label: "Tạm dừng", tone: "danger" },
};

export const campaignStatus: LabelMap = {
  DRAFT: { label: "Nháp", tone: "neutral" },
  RUNNING: { label: "Đang chạy", tone: "success" },
  ENDED: { label: "Đã kết thúc", tone: "ink" },
};

export const campaignTypes: Record<string, string> = {
  SAMPLE: "Gửi hàng mẫu",
  AFFILIATE: "Affiliate hoa hồng",
  PAID: "Booking trả phí",
  LIVESTREAM: "Livestream",
  OTHER: "Khác",
};

export const memberStatus: LabelMap = {
  INVITED: { label: "Đã mời", tone: "neutral" },
  SAMPLE_SENT: { label: "Đã gửi mẫu", tone: "warning" },
  CONTENT_POSTED: { label: "Đã lên video", tone: "accent" },
  DONE: { label: "Hoàn thành", tone: "success" },
  CANCELLED: { label: "Hủy", tone: "danger" },
};

export const orderStatus: LabelMap = {
  NEW: { label: "Mới", tone: "neutral" },
  CONFIRMED: { label: "Đã xác nhận", tone: "ink" },
  SHIPPING: { label: "Đang giao", tone: "warning" },
  DELIVERED: { label: "Đã giao", tone: "success" },
  CANCELLED: { label: "Đã hủy", tone: "danger" },
  RETURNED: { label: "Hoàn hàng", tone: "danger" },
};

export const issueType: LabelMap = {
  COMPLAINT: { label: "Khiếu nại", tone: "warning" },
  SWAP: { label: "Tráo hàng", tone: "danger" },
  RETURN: { label: "Đổi / trả", tone: "neutral" },
};

export const issueStatus: LabelMap = {
  OPEN: { label: "Mới", tone: "danger" },
  PROCESSING: { label: "Đang xử lý", tone: "warning" },
  RESOLVED: { label: "Đã xử lý", tone: "success" },
  REJECTED: { label: "Từ chối", tone: "neutral" },
};

export const customerType: LabelMap = {
  RETAIL: { label: "Khách lẻ", tone: "neutral" },
  WHOLESALE: { label: "Khách sỉ", tone: "ink" },
};

export const campaignMetric: Record<string, string> = {
  MONTHLY_REVENUE: "Doanh số trong tháng",
  MONTHLY_ORDERS: "Số đơn trong tháng",
  TOTAL_REVENUE: "Tổng doanh số tích lũy",
};

export const occasionType: LabelMap = {
  BIRTHDAY: { label: "Sinh nhật", tone: "accent" },
  HOLIDAY: { label: "Ngày lễ", tone: "ink" },
  SALE: { label: "Ngày sale", tone: "warning" },
};

export const orderChannels = ["Facebook", "Zalo", "Instagram", "TikTok", "Website", "Gọi điện", "Tại cửa hàng", "Khác"];
export const paymentMethods: Record<string, string> = {
  COD: "COD",
  TRANSFER: "Chuyển khoản",
  CASH: "Tiền mặt",
};
export const issuePlatforms = ["TikTok Shop", "Shopee", "Lazada", "Đơn ngoài", "Khác"];

/** Revenue only counts orders that were not cancelled or returned. */
export const REVENUE_STATUSES = ["NEW", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;

/** Prisma filter for sales revenue: active statuses, exchange shipments excluded (they are totalled separately). */
export const REVENUE_WHERE = { status: { in: [...REVENUE_STATUSES] }, isExchange: false };

export function countsAsRevenue(order: { status: string; isExchange: boolean }) {
  return !order.isExchange && (REVENUE_STATUSES as readonly string[]).includes(order.status);
}

export function isActiveOrder(order: { status: string }) {
  return (REVENUE_STATUSES as readonly string[]).includes(order.status);
}

export function orderKind(order: { isExchange: boolean; exchangeFee: number; isKoc: boolean }): { label: string; tone: Tone } | null {
  if (order.isExchange) return { label: order.exchangeFee ? `Đổi trả ${order.exchangeFee / 1000}k` : "Đổi trả", tone: "warning" };
  if (order.isKoc) return { label: "KOC", tone: "accent" };
  return null;
}

export type Tier = { key: string; label: string; min: number };
export const tiers: Tier[] = [
  { key: "MEGA", label: "Mega", min: 1_000_000 },
  { key: "MACRO", label: "Macro", min: 500_000 },
  { key: "MID", label: "Mid-tier", min: 100_000 },
  { key: "MICRO", label: "Micro", min: 10_000 },
  { key: "NANO", label: "Nano", min: 0 },
];

export function tierOf(followers: number): Tier {
  return tiers.find((t) => followers >= t.min) ?? tiers[tiers.length - 1];
}

export function tierRange(key: string): { gte?: number; lt?: number } | null {
  const index = tiers.findIndex((t) => t.key === key);
  if (index < 0) return null;
  const tier = tiers[index];
  const upper = index > 0 ? tiers[index - 1].min : undefined;
  return { gte: tier.min, ...(upper ? { lt: upper } : {}) };
}
