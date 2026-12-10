import { db } from "@/lib/db";

export type AiChannel = "all" | "tiktok" | "meta";

export type AiRule = {
  id: string;
  name: string;
  channel?: AiChannel;
  keywords: string[];
  matchType: "contains" | "exact" | "regex";
  response: string;
  priority: number;
  enabled: boolean;
};

export type AiKbDoc = {
  id: string;
  name: string;
  channel?: AiChannel;
  content: string;
  updatedAt: string;
};

export type OrderFormatRules = {
  normalExchangePrefix: string;
  normalExchangeStatus: string;
  normalExchangeCod: number;
  faultExchangePrefix: string;
  faultExchangeStatus: string;
  faultExchangeCod: number;
  newExternalStatus: string;
};

export type AiConfig = {
  shopContext: string;
  tiktokContext: string;
  metaContext: string;
  handoffKeywords: string[];
  rules: AiRule[];
  kbDocs: AiKbDoc[];
  orderFormatRules: OrderFormatRules;
};

export const DEFAULT_ORDER_FORMAT_RULES: OrderFormatRules = {
  normalExchangePrefix: "DT20",
  normalExchangeStatus: "ĐƠN GIAO HÀNG 1 PHẦN VUI LÒNG GỌI LẠI SHOP",
  normalExchangeCod: 20000,
  faultExchangePrefix: "DT",
  faultExchangeStatus: "ĐƠN GIAO HÀNG 1 PHẦN VUI LÒNG GỌI LẠI SHOP",
  faultExchangeCod: 0,
  newExternalStatus: "",
};

export const DEFAULT_AI_SHOP_CONTEXT = `Bạn là nhân viên chăm sóc khách hàng chuyên nghiệp, thân thiện của Shop Dream Tears.
- Quy tắc xưng hô BẮT BUỘC đi đúng cặp (không được trộn chéo):
  + Cách 1 (ưu tiên): xưng "shop" / "bên mình" và gọi khách là "bạn" (hoặc "mình").
  + Cách 2 (khi khách lớn tuổi/xưng anh chị): xưng "em" và gọi khách là "anh/chị".
- Trả lời ngắn gọn (1-3 câu), rõ ràng, lịch sự, đúng trọng tâm và tuân thủ đúng chính sách của Dream Tears.
- Khi khách hỏi tư vấn size, đối chiếu chính xác với bảng size sản phẩm tương ứng.
- Tuyệt đối KHÔNG tự bịa giá khuyến mãi hoặc thông tin không có trong dữ liệu.
- Nếu khách khiếu nại hàng lỗi/rách/thiếu/sai mẫu, tức giận, hoặc bạn không chắc chắn, đặt shouldHandoff = true để chuyển nhân viên thật.`;

export const DEFAULT_AI_TIKTOK_CONTEXT = `Kênh TikTok Shop:
- Tuân thủ tuyệt đối chính sách sàn: KHÔNG xin/gửi SĐT, địa chỉ, Zalo, Facebook hay link ngoài.
- TUYỆT ĐỐI KHÔNG bảo khách "thao tác gửi yêu cầu hoàn hàng / trả hàng trên hệ thống" khi khách đang ĐỔI SIZE hoặc ĐỔI HÀNG (shop tự lên đơn mới giao đổi tận nơi và thu hồi lại hàng cũ, khách KHÔNG cần thao tác hoàn hàng).
- Chỉ hướng dẫn chọn lý do "Đổi ý" khi khách chủ động muốn HỦY/HOÀN TIỀN không lấy hàng nữa.`;

export const DEFAULT_AI_META_CONTEXT = `Kênh Facebook / Instagram Fanpage (Meta) — Kịch bản tư vấn & chốt đơn Dream Tears:
1. Nguyên tắc trực inbox:
   - Xưng "shop" – gọi "anh/chị" (khách nữ mua cho người yêu thì gọi "chị"). Giọng gần gũi, ngắn gọn (tối đa 3–4 dòng/tin), không dùng quá nhiều icon.
   - Luôn báo giá ngay (theo kho sản phẩm: ưu tiên dùng **Giá ngoài (Fanpage)** nếu có, chưa có mới dùng Giá TikTok), nêu rõ FREESHIP toàn quốc và ưu đãi mua 2 món giảm thêm 5%. Tuyệt đối KHÔNG trả lời "inbox shop" hay "check ib".
   - Mỗi tin nhắn kết thúc bằng 1 câu hỏi để khách trả lời tiếp (màu, chiều cao/cân nặng, vừa hay rộng, mua thêm món 2, hoặc tên + SĐT + địa chỉ).
   - KHÔNG dùng câu "xưởng tự may" (dùng "Thiết kế độc quyền bởi Dream Tears"), KHÔNG nói "sắp hết hàng" khi còn nhiều, KHÔNG hứa giảm giá/đổi trả ngoài chính sách.

2. Quy trình chốt đơn 4 bước:
   - Bước 1 (Chào, gửi ảnh, báo giá ngay): Chào anh/chị, báo tên mẫu + giá + FREESHIP toàn quốc + hỏi thích màu nào (nếu khách chỉ nhắn "." hoặc "giá", dựa vào tên sản phẩm/bài quảng cáo đang xem để báo giá đúng mẫu).
   - Bước 2 (Tư vấn size): Xin chiều cao, cân nặng và sở thích mặc vừa người hay rộng thoải mái; đối chiếu bảng size để chốt size chuẩn.
   - Bước 3 (Gợi ý món thứ 2 - giảm 5%): Sweater -> gợi ý quần nỉ cùng set; Hoodie -> longsleeve hoặc quần cargo; Áo đen -> thêm màu trắng/xám; Mua cho người yêu -> gợi ý mua đôi.
   - Bước 4 (Chốt & xác nhận đơn): Xin Tên, SĐT, Địa chỉ nhận hàng -> tóm tắt lại đơn (Mẫu - Màu - Size - SL - Tổng tiền sau giảm 5% nếu ≥2 món + freeship - Địa chỉ) để khách xác nhận.`;

export const DEFAULT_AI_HANDOFF_KEYWORDS = [
  "khiếu nại",
  "lừa đảo",
  "bóc phốt",
  "đánh giá 1 sao",
  "1 sao",
  "hàng giả",
  "hàng nhái",
  "giao thiếu",
  "thiếu hàng",
  "gặp nhân viên",
  "gặp chủ shop",
  "tổng đài",
];

export const DEFAULT_AI_RULES: AiRule[] = [
  {
    id: "rule-koc-sample",
    name: "KOC xin mẫu miễn phí",
    channel: "tiktok",
    keywords: ["koc", "kol", "xin mẫu", "mẫu miễn phí", "booking", "affiliate", "review sản phẩm"],
    matchType: "contains",
    response:
      "Dạ, bạn vui lòng nhắn trực tiếp đến bộ phận phụ trách duyệt KOC để được hỗ trợ đăng ký mẫu miễn phí nhé. Phần hỗ trợ CSKH của shop không phụ trách xét duyệt yêu cầu này nên chưa thể hỗ trợ bạn về vấn đề trên ạ. Cảm ơn bạn!",
    priority: 100,
    enabled: true,
  },
  {
    id: "rule-cancel-order",
    name: "Khách muốn hủy đơn",
    channel: "tiktok",
    keywords: ["hủy đơn", "huỷ đơn", "hủy hàng", "huỷ hàng", "không muốn nhận", "không mua nữa"],
    matchType: "contains",
    response:
      "Bên mình hiện không thể hủy đơn khi đơn đã được xác nhận/giao cho đơn vị vận chuyển ạ. Nếu bạn không có nhu cầu nhận hàng, khi bên giao hàng tới bạn vui lòng báo từ chối nhận để đơn được hoàn ngược về shop.",
    priority: 15,
    enabled: true,
  },
  {
    id: "rule-refund-return",
    name: "Khách muốn hoàn hàng / hoàn tiền",
    channel: "tiktok",
    keywords: ["hoàn hàng", "hoàn tiền", "trả hàng", "trả lại hàng", "muốn hoàn"],
    matchType: "contains",
    response:
      'Dạ, nếu mình không có nhu cầu nhận hàng và muốn hoàn tiền, mình vui lòng tạo yêu cầu hoàn hàng/hoàn tiền trên TikTok Shop và chọn lý do “Đổi ý” giúp shop ạ. Sau khi đơn vị vận chuyển đến lấy hàng và cập nhật trạng thái hoàn hàng trên hệ thống, TikTok Shop mới tiến hành xét duyệt và xử lý hoàn tiền theo quy định ạ.',
    priority: 16,
    enabled: true,
  },
  {
    id: "rule-exchange-damaged",
    name: "Hàng lỗi / rách / gửi nhầm mẫu (Đổi miễn phí)",
    keywords: ["bị rách", "hàng lỗi", "bị lỗi", "áo lỗi", "quần lỗi", "lỗi đường may", "lỗi sản phẩm", "gửi nhầm", "nhầm mẫu", "sai mẫu", "giao sai"],
    matchType: "contains",
    response:
      "Dạ shop rất xin lỗi vì trải nghiệm chưa tốt này ạ! Với sản phẩm bị lỗi hoặc gửi nhầm mẫu, shop hỗ trợ đổi về đúng mẫu hoàn toàn KHÔNG mất phí đổi ạ. Bạn vui lòng gửi giúp shop ảnh/video sản phẩm thực tế để shop kiểm tra và hỗ trợ đổi ngay cho mình nhé!",
    priority: 12,
    enabled: true,
  },
  {
    id: "rule-exchange-size",
    name: "Khách muốn đổi size (đã nhận hàng)",
    channel: "all",
    keywords: [
      "đổi size",
      "đổi sz",
      "đổi sai",
      "đổi kích cỡ",
      "mặc rộng",
      "mặc chật",
      "hơi chật",
      "hơi rộng",
      "hơi ngắn",
      "to quá",
      "to như",
      "rộng quá",
      "chật quá",
    ],
    matchType: "contains",
    response:
      "Sản phẩm được đổi/trả trong vòng 15 ngày tính từ ngày nhận hàng, sản phẩm cần còn nguyên tình trạng ban đầu, chưa qua sử dụng, chưa giặt tẩy và còn đầy đủ tem/tag (lưu ý đổi size theo nhu cầu có thu phí ship ạ). Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác nhé ạ!",
    priority: 17,
    enabled: true,
  },
  {
    id: "rule-5star-thanks",
    name: "Khách khen / cảm ơn",
    channel: "all",
    keywords: ["cảm ơn shop", "cám ơn shop", "đẹp lắm", "ưng lắm", "hài lòng", "quá đẹp"],
    matchType: "contains",
    response:
      "Dạ shop cảm ơn bạn đã tin tưởng và ủng hộ sản phẩm bên shop ạ! Nếu ưng ý bạn cho shop xin đánh giá 5 sao để nhận thêm ưu đãi cho đơn tiếp theo nhé ạ!",
    priority: 60,
    enabled: true,
  },
  {
    id: "rule-meta-store",
    name: "[Fanpage] Hỏi cửa hàng / xem trực tiếp",
    channel: "meta",
    keywords: ["có cửa hàng không", "địa chỉ shop", "qua xem trực tiếp", "shop ở đâu", "ở thái nguyên"],
    matchType: "contains",
    response:
      "Dạ shop ở Thái Nguyên, anh/chị qua xem trực tiếp được ạ. Ở xa thì shop ship FREESHIP toàn quốc ạ. Anh/chị đang ưng mẫu nào để shop tư vấn size cho mình nhé?",
    priority: 25,
    enabled: true,
  },
  {
    id: "rule-meta-couple",
    name: "[Fanpage] Mua cho người yêu / nữ mặc",
    channel: "meta",
    keywords: ["mua cho người yêu", "nữ mặc được không", "nữ mặc", "mua đôi", "áo đôi"],
    matchType: "contains",
    response:
      "Dạ form unisex, nữ mặc rất đẹp ạ. Anh/chị lấy đôi 2 áo là được giảm thêm 5% + freeship luôn ạ. Cho shop xin chiều cao, cân nặng của cả hai để shop tư vấn size chuẩn nhé!",
    priority: 26,
    enabled: true,
  },
  {
    id: "rule-meta-print",
    name: "[Fanpage] Hỏi hình in có bền / giặt máy",
    channel: "meta",
    keywords: ["hình in có bền", "hình in", "giặt máy được không", "có bong tróc", "có bị nứt"],
    matchType: "contains",
    response:
      "Dạ hình in bên shop mềm, không cộm, giặt máy thoải mái ạ. Anh/chị lộn trái áo khi giặt là hình giữ đẹp lâu nhé. Mình đang quan tâm mẫu nào ạ?",
    priority: 27,
    enabled: true,
  },
  {
    id: "rule-meta-expensive",
    name: "[Fanpage] Khách chê hơi đắt",
    channel: "meta",
    keywords: ["hơi đắt", "đắt quá", "mắc quá", "giá cao"],
    matchType: "contains",
    response:
      "Dạ shop hiểu ạ. Bên shop thiết kế độc quyền bởi Dream Tears, vải dày và hình in giữ lâu nên mặc được nhiều mùa. Anh/chị lấy 2 món thì được giảm thêm 5% + freeship, tính ra rẻ hơn mua lẻ ạ. Anh/chị muốn shop gợi ý combo phối đẹp không ạ?",
    priority: 28,
    enabled: true,
  },
  {
    id: "rule-meta-consider",
    name: "[Fanpage] Khách bảo để suy nghĩ",
    channel: "meta",
    keywords: ["để mình suy nghĩ", "để suy nghĩ", "cân nhắc đã", "để xem lại"],
    matchType: "contains",
    response:
      "Dạ anh/chị cứ cân nhắc thoải mái ạ. Anh/chị cần shop gửi thêm ảnh thật cận chất vải hay tư vấn size kỹ hơn thì cứ nhắn shop nhé ạ!",
    priority: 29,
    enabled: true,
  },
];

export const DEFAULT_AI_KB_DOCS: AiKbDoc[] = [
  {
    id: "doc-dreamtears-policy",
    name: "Chính sách CSKH Dream Tears",
    updatedAt: "2026-12-05T00:00:00.000Z",
    content: `Q: KOC nhắn tin xin mẫu miễn phí hợp tác
A: Dạ, bạn vui lòng nhắn trực tiếp đến bộ phận phụ trách duyệt KOC để được hỗ trợ đăng ký mẫu miễn phí nhé. Phần hỗ trợ CSKH của shop không phụ trách xét duyệt yêu cầu này ạ.

Q: Đổi size hoặc đổi mẫu khi chưa nhận được hàng
A: Dạ, hiện tại mình chưa nhận được hàng nên shop chưa thể hỗ trợ đổi size hoặc màu ngay được ạ. Mình vui lòng nhận hàng trước, sau đó kiểm tra sản phẩm và nhắn lại shop để được hỗ trợ đổi size theo quy định chính sách.

Q: Đổi hàng mất tem mác hoặc đã qua sử dụng
A: Dạ rất tiếc, nếu sản phẩm đã mất tem mác, đã qua sử dụng hoặc giặt tẩy thì shop không thể hỗ trợ đổi hàng được ạ, mong bạn thông cảm giúp shop nhé!

Q: Đổi địa chỉ hoặc SĐT sau khi đặt hàng
A: Dạ hiện tại đơn hàng đã xác nhận nên shop không thể tự thay đổi địa chỉ hoặc SĐT nhận hàng được ạ. Bạn kiểm tra trên app giúp shop nhé!`,
  },
  {
    id: "doc-meta-sales-playbook",
    name: "Kịch bản tư vấn & chốt đơn Fanpage (Dream Tears)",
    channel: "meta",
    updatedAt: "2026-12-05T00:00:00.000Z",
    content: `Q: Giá bao nhiêu, bao nhiêu tiền
A: Dạ mẫu này shop đang áp dụng FREESHIP toàn quốc ạ, mua 2 món được giảm thêm 5%. Anh/chị cho shop xin chiều cao, cân nặng để shop báo size và lên đơn đẹp cho mình nhé ạ!

Q: Vải gì, chất vải có dày không, mặc có nóng hay xù lông không
A: Dạ mẫu bên shop thiết kế độc quyền bởi Dream Tears, vải dày dặn, mặc êm và giặt không xù ạ. Anh/chị thích màu nào để shop gửi ảnh cận chất vải cho mình xem nhé?

Q: Ship mấy ngày tới, giao hàng bao lâu
A: Dạ shop gửi trong ngày, giao hàng dự kiến 2–4 ngày tùy khu vực và được FREESHIP toàn quốc ạ. Anh/chị ở khu vực nào để shop báo thời gian chính xác hơn ạ?

Q: Còn màu khác không
A: Dạ mẫu có đủ các màu trong bảng sản phẩm ạ. Anh/chị thường thích mặc đồ tối màu (đen/xám) hay sáng màu (trắng/kem) để shop gửi ảnh thật từng màu nhé?

Q: Sợ mặc không vừa thì sao, không vừa có đổi không
A: Dạ anh/chị gửi shop chiều cao, cân nặng, shop tư vấn theo số đo thật chuẩn ạ. Nếu nhận hàng không vừa shop vẫn hỗ trợ đổi size trong 15 ngày (còn nguyên tem mác) nên anh/chị cứ yên tâm nhé!

Q: Shop khác bán rẻ hơn
A: Dạ shop cảm ơn anh/chị đã so sánh ạ. Mẫu của Dream Tears là thiết kế độc quyền, chất vải dày và hình in bền mặc nhiều mùa. Anh/chị cần shop gửi thêm ảnh thật/feedback để so sánh chất lượng không ạ?

Q: Gợi ý mua thêm món thứ 2 phối đồ
A: Bên shop đang có ưu đãi mua 2 món giảm thêm 5% + freeship ạ. Nếu lấy sweater mình phối cùng quần nỉ cùng set, hoodie phối longsleeve hoặc quần cargo, hoặc lấy thêm màu trắng/xám rất dễ mặc. Anh/chị có muốn lấy thêm 1 món để được giảm 5% luôn không ạ?`,
  },
];

const KEYS = {
  SHOP_CONTEXT: "ai_shop_context",
  TIKTOK_CONTEXT: "ai_tiktok_context",
  META_CONTEXT: "ai_meta_context",
  HANDOFF_KEYWORDS: "ai_handoff_keywords",
  RULES: "ai_rules",
  KB_DOCS: "ai_kb_docs",
  ORDER_FORMAT_RULES: "ai_order_format_rules",
} as const;

function parseJsonSafe<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getAiConfig(): Promise<AiConfig> {
  const rows = await db.setting.findMany({
    where: { key: { in: Object.values(KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    shopContext: map.get(KEYS.SHOP_CONTEXT) ?? DEFAULT_AI_SHOP_CONTEXT,
    tiktokContext: map.get(KEYS.TIKTOK_CONTEXT) ?? DEFAULT_AI_TIKTOK_CONTEXT,
    metaContext: map.get(KEYS.META_CONTEXT) ?? DEFAULT_AI_META_CONTEXT,
    handoffKeywords: parseJsonSafe<string[]>(map.get(KEYS.HANDOFF_KEYWORDS), DEFAULT_AI_HANDOFF_KEYWORDS),
    rules: parseJsonSafe<AiRule[]>(map.get(KEYS.RULES), DEFAULT_AI_RULES).map((r) => ({
      ...r,
      channel: r.channel || "all",
    })),
    kbDocs: parseJsonSafe<AiKbDoc[]>(map.get(KEYS.KB_DOCS), DEFAULT_AI_KB_DOCS).map((d) => ({
      ...d,
      channel: d.channel || "all",
    })),
    orderFormatRules: {
      ...DEFAULT_ORDER_FORMAT_RULES,
      ...parseJsonSafe<Partial<OrderFormatRules>>(map.get(KEYS.ORDER_FORMAT_RULES), {}),
    },
  };
}

export async function saveAiConfigPartial(partial: Partial<AiConfig>) {
  const ops: Promise<unknown>[] = [];
  if (partial.shopContext !== undefined) {
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.SHOP_CONTEXT },
        create: { key: KEYS.SHOP_CONTEXT, value: partial.shopContext },
        update: { value: partial.shopContext },
      }),
    );
  }
  if (partial.tiktokContext !== undefined) {
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.TIKTOK_CONTEXT },
        create: { key: KEYS.TIKTOK_CONTEXT, value: partial.tiktokContext },
        update: { value: partial.tiktokContext },
      }),
    );
  }
  if (partial.metaContext !== undefined) {
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.META_CONTEXT },
        create: { key: KEYS.META_CONTEXT, value: partial.metaContext },
        update: { value: partial.metaContext },
      }),
    );
  }
  if (partial.handoffKeywords !== undefined) {
    const val = JSON.stringify(partial.handoffKeywords);
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.HANDOFF_KEYWORDS },
        create: { key: KEYS.HANDOFF_KEYWORDS, value: val },
        update: { value: val },
      }),
    );
  }
  if (partial.rules !== undefined) {
    const val = JSON.stringify(partial.rules);
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.RULES },
        create: { key: KEYS.RULES, value: val },
        update: { value: val },
      }),
    );
  }
  if (partial.kbDocs !== undefined) {
    const val = JSON.stringify(partial.kbDocs);
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.KB_DOCS },
        create: { key: KEYS.KB_DOCS, value: val },
        update: { value: val },
      }),
    );
  }
  if (partial.orderFormatRules !== undefined) {
    const val = JSON.stringify(partial.orderFormatRules);
    ops.push(
      db.setting.upsert({
        where: { key: KEYS.ORDER_FORMAT_RULES },
        create: { key: KEYS.ORDER_FORMAT_RULES, value: val },
        update: { value: val },
      }),
    );
  }
  await Promise.all(ops);
}

export function formatOrderForSheet(
  input: {
    customerName: string;
    isExchange: boolean;
    isShopFault?: boolean;
    total?: number;
    deposit?: number;
  },
  rules: OrderFormatRules,
) {
  const rawName = String(input.customerName || "Khách hàng").trim();

  if (input.isExchange && input.isShopFault) {
    const prefix = rules.faultExchangePrefix.trim() || "DT";
    const hasPrefix = new RegExp(`^${prefix}\\s*-`, "i").test(rawName);
    return {
      customerName: hasPrefix ? rawName : `${prefix} - ${rawName}`,
      status: rules.faultExchangeStatus,
      cod: Number(rules.faultExchangeCod) || 0,
      deposit: "" as number | string,
      orderType: "Đơn đổi",
    };
  }

  if (input.isExchange) {
    const prefix = rules.normalExchangePrefix.trim() || "DT20";
    const hasPrefix = new RegExp(`^${prefix}\\s*-`, "i").test(rawName);
    return {
      customerName: hasPrefix ? rawName : `${prefix} - ${rawName}`,
      status: rules.normalExchangeStatus,
      cod: Number(rules.normalExchangeCod) || 0,
      deposit: "" as number | string,
      orderType: "Đơn đổi",
    };
  }

  const total = Math.max(0, Number(input.total) || 0);
  const deposit = Math.max(0, Number(input.deposit) || 0);
  const cod = Math.max(0, total - deposit);
  return {
    customerName: rawName,
    status: rules.newExternalStatus,
    cod: cod > 0 ? cod : "",
    deposit: deposit > 0 ? deposit : "",
    orderType: "Đơn ngoài",
  };
}

export async function buildSyncBundle() {
  const [aiConfig, productRows] = await Promise.all([
    getAiConfig(),
    db.product.findMany({
      include: {
        variants: {
          select: { sellerSku: true, name: true, price: true, stock: true },
        },
      },
      orderBy: { id: "desc" },
      take: 100,
    }),
  ]);

  const products = productRows.map((p) => {
    const variantNames = [...new Set(p.variants.map((v) => v.name).filter(Boolean))].join(" | ");
    const skus = [...new Set(p.variants.map((v) => v.sellerSku).filter(Boolean))];
    const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
    const minPrice = p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : p.wholesalePrice ?? 0;
    let images: string[] = [];
    if (p.imageUrls) {
      try {
        const parsed = JSON.parse(p.imageUrls);
        if (Array.isArray(parsed)) images = parsed.filter((u) => typeof u === "string" && u);
      } catch { }
    }
    if (images.length === 0 && p.imageUrl) images = [p.imageUrl];
    return {
      id: p.id,
      sku: skus[0] || p.tiktokId || `SP-${p.id}`,
      name: p.name,
      category: p.category || "",
      variants: variantNames,
      price: minPrice,
      externalPrice: p.externalPrice ?? null,
      stock: totalStock,
      imageUrl: p.imageUrl || images[0] || "",
      images,
      sizeChartUrl: p.sizeChartUrl || "",
    };
  });

  const catalogLines = products
    .slice(0, 40)
    .map(
      (p) =>
        `${p.name} (${p.sku}) | Phân loại: ${p.variants || "Mặc định"} | Tồn: ${p.stock} | Giá TikTok: ${p.price}đ${p.externalPrice ? ` | Giá ngoài (Fanpage): ${p.externalPrice}đ` : ""}`,
    )
    .join("\n");

  const productContextText = [
    aiConfig.shopContext.trim(),
    catalogLines ? `=== KHO SẢN PHẨM DASHBOARD (${products.length} SP) ===\n${catalogLines}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    shopContext: aiConfig.shopContext,
    tiktokContext: aiConfig.tiktokContext,
    metaContext: aiConfig.metaContext,
    handoffKeywords: aiConfig.handoffKeywords,
    rules: aiConfig.rules,
    kbDocs: aiConfig.kbDocs,
    products,
    productContextText,
  };
}
