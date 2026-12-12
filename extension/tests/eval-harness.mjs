/**
 * Conversation Evaluation Harness for AutoTik.
 * Imports the EXACT production pipeline from src/shared/pipeline.js
 * so evaluation never drifts from real service-worker behavior.
 * Run with: node tests/eval-harness.mjs
 */

import assert from 'node:assert/strict';
import { runConversationPipeline } from '../src/shared/pipeline.js';
import { DEFAULT_RULES, DEFAULT_SETTINGS } from '../src/shared/constants.js';
import { DEFAULT_KB_DOCS } from '../src/shared/default-kb.js';

const allKbChunks = DEFAULT_KB_DOCS.flatMap((d) =>
  d.chunks.map((c) => ({ ...c, docName: d.name }))
);

async function runOfflinePipeline(payload) {
  return runConversationPipeline({
    payload: { conversationId: 'eval-conv', ...payload },
    settings: { ...DEFAULT_SETTINGS, enabled: true, useGeminiFallback: false, geminiApiKey: '' },
    rules: DEFAULT_RULES,
    kbChunks: allKbChunks,
    learnedExamples: [],
    messageHash: 'eval-hash',
    generateAiReply: null,
  });
}

const EVAL_CASES = [
  {
    name: 'Tư vấn size áo T-shirt 1m75 72kg',
    input: { lastCustomerMessage: 'Mình cao 1m75 nặng 72kg mặc áo phông này size nào?', productContext: 'Áo T-Shirt Dream Tears' },
    check: (res) => res.action === 'reply' && res.source === 'size_chart' && /size L/i.test(res.replyText),
  },
  {
    name: 'Tư vấn size Quần Cargo 1m71 63kg',
    input: { lastCustomerMessage: '1m71 63kg mặc vừa không shop', productContext: 'Quần Dài Cargo' },
    check: (res) => res.action === 'reply' && res.source === 'size_chart' && /size M/i.test(res.replyText),
  },
  {
    name: 'Thẻ SP Quần Dài Vải Gió Nhăn 4 Size (MSP : QN5) + 1m72 65kg -> nhận diện Quần Dài 4 Size M (KHÔNG Tư vấn chung)',
    input: {
      lastCustomerMessage: '1m72 65kg mặc size nào',
      productContext:
        'Sản phẩm Quần Dài Nam Đen Loca Brand , False Memory , Chất Vải Gió Nhăn Cao Cấp Đã Qua Xử Lí Phong Cách Đường Phố , Có 4 Size Số , MSP : QN5 319.130₫ Đã bán 324',
    },
    check: (res) =>
      res.action === 'reply' &&
      res.source === 'size_chart' &&
      res.chartName !== 'Tư vấn chung' &&
      /size M/i.test(res.replyText),
  },
  {
    name: 'Tư vấn size Hoodie 1m76 78kg',
    input: { lastCustomerMessage: 'Mình 78kg mặc áo hoodie size gì', productContext: 'Áo Hoodie' },
    check: (res) => res.action === 'reply' && res.source === 'size_chart' && /size XL/i.test(res.replyText) && !/tăng 1 size/i.test(res.replyText),
  },
  {
    name: 'sns.snsnh: "Nam M82 mặc cộc không ạ" trên Set Bộ -> nhận diện Áo Sweater (KHÔNG Long Tee, KHÔNG tăng 1 size)',
    input: {
      lastCustomerMessage: 'Nam M82 mặc cộc không ạ',
      productContext: '( Combo 2 Bộ ) Set Bộ Nam Nữ Dream Tears',
    },
    check: (res) =>
      res.action === 'reply' &&
      /Sweater/i.test(res.replyText) &&
      !/Long Tee/i.test(res.replyText) &&
      /XL/.test(res.replyText) &&
      !/tăng 1 size|2XL/i.test(res.replyText),
  },
  {
    name: 'datnguyen84545848: "m65 50kg mún mặc trên mông thì size nào" trên Áo Phông (dù có KHO SẢN PHẨM BACKEND chứa Long Tee) -> Áo T-Shirt S, KHÔNG Long Tee, KHÔNG tăng size',
    input: {
      lastCustomerMessage: 'm65 50kg mún mặc trên mông thì size nào',
      productContext:
        'Sản phẩm Áo Phông Đen Nam BEYOND Dream Tears 195.020₫ Đã bán 52522\n\n=== KHO SẢN PHẨM BACKEND ===\nÁo Thun Dài Tay Long Tee (LT7)',
    },
    check: (res) =>
      res.action === 'reply' &&
      /T-Shirt/i.test(res.replyText) &&
      !/Long Tee/i.test(res.replyText) &&
      /size S/i.test(res.replyText) &&
      !/tăng lên size/i.test(res.replyText),
  },
  {
    name: 'Khách >85kg (1m78 90kg) -> từ chối khéo vì XL tối đa 85kg',
    input: { lastCustomerMessage: 'Shop ơi 1m78 90kg mặc size nào vừa ạ' },
    check: (res) => res.action === 'reply' && /85kg/.test(res.replyText) && /chật|chưa có size/i.test(res.replyText),
  },
  {
    name: 'Khách <45kg (39kg / 37kg) -> từ chối khéo vì S tối thiểu 45kg (KHÔNG báo vừa S)',
    input: { lastCustomerMessage: '1m52 39kg mặc size nào vừa ạ' },
    check: (res) => res.action === 'reply' && /45kg/.test(res.replyText) && /rộng|chưa có size nhỏ hơn/i.test(res.replyText),
  },
  {
    name: 'Khách <45kg (37kg) trên Sweater -> từ chối khéo vì <45kg',
    input: {
      lastCustomerMessage: '37kg mặc vừa không shop',
      productContext: 'Áo Sweater Cổ Tròn BEYOND',
    },
    check: (res) => res.action === 'reply' && /45kg/.test(res.replyText) && /rộng|chưa có size nhỏ hơn/i.test(res.replyText),
  },
  {
    name: 'KOC nhắn trước rồi gửi "Đây là kênh em ạ" -> nhận diện KOC từ lịch sử chat',
    input: {
      lastCustomerMessage: 'Đây là kênh em ạ',
      messages: [
        { sender: 'customer', text: 'E là KOC lhe hợp tác lên video review ạ' },
        { sender: 'shop', text: 'Cảm ơn bạn đã liên hệ!' },
        { sender: 'customer', text: 'Đây là kênh em ạ' },
      ],
    },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-koc',
  },
  {
    name: 'KOC xin mẫu',
    input: { lastCustomerMessage: 'Shop ơi mình là KOC xin mẫu review được không?' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-koc',
  },
  {
    name: 'Khách muốn hủy đơn',
    input: { lastCustomerMessage: 'Shop ơi hủy đơn giúp mình với' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-cancel-order',
  },
  {
    name: 'Khách muốn hoàn hàng',
    input: { lastCustomerMessage: 'Mình muốn hoàn hàng hoàn tiền ạ' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-refund',
  },
  {
    name: 'Khách đổi size khi đã nhận hàng',
    input: { lastCustomerMessage: 'Quần mình nhận hơi rộng shop hỗ trợ mình đổi size được ko' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-exchange-size',
  },
  {
    name: 'Khách đổi hàng mất tem mác',
    input: { lastCustomerMessage: 'Áo mình cắt tag mất rồi có đổi được không shop?' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-no-tag',
  },
  {
    name: 'Khách cảm ơn -> voucher 5 sao',
    input: { lastCustomerMessage: 'Thanks shop nha' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-thanks' && /5⭐/.test(res.replyText),
  },
  {
    name: 'Đã có phiếu kho vận J&T + khách báo 4 hôm chưa tới -> Handoff',
    input: {
      lastCustomerMessage: '4 hôm rồi\nhàng thì chưa tới',
      messages: [
        { sender: 'shop', text: 'Đã tạo thành công phiếu dịch vụ của bạn. Nhà cung cấp kho vận J&T Express sẽ trả lời trong 24 giờ.' },
        { sender: 'customer', text: '4 hôm rồi' },
        { sender: 'customer', text: 'hàng thì chưa tới' },
      ],
    },
    check: (res) => res.action === 'handoff',
  },
  {
    name: 'Hàng bị rách / gửi nhầm mẫu -> đổi về đúng mẫu KHÔNG mất phí đổi',
    input: { lastCustomerMessage: 'Áo giao tới bị rách tay áo rồi shop ơi, mình muốn đổi về đúng mẫu' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-defect-wrong-item' && /KHÔNG mất phí đổi/.test(res.replyText),
  },
  {
    name: 'Đổi size theo nhu cầu -> có thu phí ship',
    input: { lastCustomerMessage: 'Đổi size có mất phí ship không shop?' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-exchange-size-fee' && /thu phí ship/i.test(res.replyText),
  },
  {
    name: 'Khách khiếu nại / đánh giá 1 sao -> Handoff',
    input: { lastCustomerMessage: 'Shop làm ăn kiểu gì vậy, mình đánh giá 1 sao và khiếu nại' },
    check: (res) => res.action === 'handoff',
  },
  {
    name: 'Khách xin SĐT / địa chỉ / Zalo -> từ chối theo chính sách TikTok',
    input: { lastCustomerMessage: 'Cho mình xin sđt hoặc kết bạn zalo mua ngoài nhé' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-no-offplatform',
  },
  {
    name: 'Khách hỏi "Tôi cần nó sớm hơn" khi đơn Đang trung chuyển -> Dự kiến giao hàng',
    input: {
      lastCustomerMessage: 'Tôi cần nó sớm hơn',
      orderContext: 'Đơn #587435554260682340 | Trạng thái: Đang trung chuyển',
    },
    check: (res) => res.action === 'reply' && res.source === 'order_status' && /Dự kiến giao hàng/.test(res.replyText),
  },
  {
    name: 'Khách hỏi "Tôi cần nó sớm hơn" khi đơn Đã giao hàng (đơn đổi) -> đang vận chuyển',
    input: {
      lastCustomerMessage: 'Tôi cần nó sớm hơn',
      orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'shop', text: 'Dạ, shop đã hỗ trợ đổi size thành công cho mình rồi ạ' },
        { sender: 'customer', text: 'Tôi cần nó sớm hơn' },
      ],
    },
    check: (res) => res.action === 'reply' && res.source === 'order_status' && /đang vận chuyển/i.test(res.replyText),
  },
  {
    name: 'Khách đính chính "Không của mình đơn đổi chứ k phải đơn mua" -> đơn đổi đang vận chuyển',
    input: {
      lastCustomerMessage: 'Không của mình đơn đổi chứ k phải đơn mua',
      orderContext: 'Đơn #587376808422442441 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'customer', text: 'Bạn ơi xem đơn đổi của mình bao giờ thì dc thế' },
        { sender: 'shop', text: 'Nếu mình muốn biết chính xác hơn... Dự kiến giao hàng.' },
        { sender: 'customer', text: 'Không của mình đơn đổi chứ k phải đơn mua' },
      ],
    },
    check: (res) => res.action === 'reply' && res.source === 'order_status' && /đơn đổi size.*đang vận chuyển/i.test(res.replyText),
  },
  {
    name: 'Combo 2 bộ nhận được 1 bộ + gửi ảnh (hi.lam89) -> Handoff nhân viên kiểm tra',
    input: {
      lastCustomerMessage: 'Combo 2 bộ sao lại nhận được 1 bộ vậy ạ',
      orderContext: 'Đơn #587390586234767099 | Trạng thái: Đã giao hàng | SP: (Combo 2 Bộ) Set Bộ Nam Nữ Dream Tears',
    },
    check: (res) => res.action === 'handoff',
  },
  {
    name: 'Ảnh 1: Đơn "Đang chờ vận chuyển" mà khách xin đổi size -> báo chưa nhận được hàng (mục 2)',
    input: {
      lastCustomerMessage: 'E muốn đổi thành size L ạ\nMà đặt lại mất giá shop hỗ trợ e đổi size luôn được không ạ',
      orderContext: 'Đơn #587499139936912410 | Trạng thái: Đang chờ vận chuyển',
    },
    check: (res) => res.action === 'reply' && res.source === 'order_status' && /chưa nhận được hàng/i.test(res.replyText),
  },
  {
    name: 'eminxgiiu: "shop ơiiii giao rùiiii mà rộng hơn thật... đổi cho em sz M" -> KHÔNG chào hỏi mặc định',
    input: {
      lastCustomerMessage: 'shop ơiiii giao rùiiii mà rộng hơn thật huhu shop trơ đổi cho em sz M vớiiiiii',
      orderContext: 'Đơn #587468840653457310 | Trạng thái: Đang trung chuyển',
    },
    check: (res) => res.ruleId !== 'rule-greeting' && res.action === 'reply',
  },
  {
    name: 'Ảnh 2: "kích cỡ không phù hợp với tôi / Áo hơi ngắn" (Đã giao hàng) -> xin ảnh tem mác đổi size',
    input: {
      lastCustomerMessage: 'kích cỡ không phù hợp với tôi\nÁo hơi ngắn',
      orderContext: 'Đơn #587476215148414883 | Trạng thái: Đã giao hàng',
    },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-exchange-size',
  },
  {
    name: 'denao706: Sau khi ghi nhận đơn đổi, khách hỏi "Khoảng bao lâu thì e nhận dc vậy ạ" -> đơn đổi đang vận chuyển',
    input: {
      lastCustomerMessage: 'Có r ạ\nKhoảng bao lâu thì e nhận dc vậy ạ',
      orderContext: 'Đơn #587222657601537848 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác ạ' },
        { sender: 'customer', text: 'Cho e hỏi mình ch lấy thông tin đổi size ạ' },
        { sender: 'shop', text: 'Dạ vâng, em ghi nhận thông tin đơn đổi của mình rồi ạ.' },
        { sender: 'customer', text: 'Có r ạ\nKhoảng bao lâu thì e nhận dc vậy ạ' },
      ],
    },
    check: (res) => res.action === 'reply' && res.source === 'order_status' && /đơn đổi size.*đang vận chuyển/i.test(res.replyText),
  },
  {
    name: 'Khách phản hồi "Shop tv size mặc rộng mà kh hỗ trợ ạ" -> hỏi đặt trên live (miễn ship)',
    input: { lastCustomerMessage: 'Shop tv size mặc rộng mà kh hỗ trợ ạ' },
    check: (res) => res.action === 'reply' && res.ruleId === 'rule-live-size-support',
  },
  {
    name: 'Phủ định: "Mình không muốn hủy đơn, chỉ hỏi bao giờ giao thôi" -> KHÔNG áp rule hủy đơn',
    input: {
      lastCustomerMessage: 'Mình không muốn hủy đơn, chỉ hỏi bao giờ giao thôi',
      orderContext: 'Đơn #587435554260682340 | Trạng thái: Đang trung chuyển',
    },
    check: (res) => res.action === 'reply' && res.ruleId !== 'rule-cancel-order' && /Dự kiến giao hàng/.test(res.replyText),
  },
  {
    name: 'Câu hỏi địa điểm mở: "shop có ship về Hà Nội không" -> đẩy sang AI (không khớp nhầm KB)',
    input: { lastCustomerMessage: 'shop có ship về Hà Nội không' },
    check: (res) => res.action === 'skip' && res.reason === 'no_rule_and_no_ai',
  },
  {
    name: 'huykenny1102 (Ảnh 1): Đã gửi ảnh tem mác, khách nhắn "E muốn đổi sz bé e cao 1m65 nặng 62kg" -> KHÔNG xin ảnh lại',
    input: {
      lastCustomerMessage: 'E muốn đổi sz bé e cao 1m65 nặng 62kg',
      productContext: 'Quần Dài Kaki Nam Đen Loca Brand',
      orderContext: 'Đơn #587316587205592816 | Trạng thái: Đang trung chuyển',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác ạ.' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'shop', text: 'Dạ shop đã nhận được ảnh rồi ạ. Bạn muốn đổi sang size gì để shop hỗ trợ mình nhé ạ?' },
        { sender: 'customer', text: 'E muốn đổi sz bé e cao 1m65 nặng 62kg' },
      ],
    },
    check: (res) => res.action === 'reply' && !/tem mác/i.test(res.replyText) && !/chưa nhận được hàng/i.test(res.replyText),
  },
  {
    name: 'ha.nguyen_1.1.0.2: Có 8 tin TikTok chatbot xen giữa + khách đã gửi ảnh & "size xl", sau đó gửi ảnh Order ID -> chốt đổi size thành công (KHÔNG xin ảnh lại)',
    input: {
      lastCustomerMessage: 'Mình có thể đổi size lớn hơn k bạn\nOrder id là đây đúng k shop',
      hasTrailingMedia: true,
      orderContext: 'Đơn #587270927055094958 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'customer', text: 'Shop ơi mình muốn đổi size to hơn 1 xíu đc ko ạ' },
        { sender: 'shop', text: 'Mình vui lòng gửi ảnh sản phẩm còn nguyên tem mác để shop hỗ trợ mình đổi size nha.' },
        { sender: 'tiktok_bot', text: 'Cảm ơn bạn đã ghé thăm DREAM TEARS' },
        { sender: 'tiktok_bot', text: 'Tôi đã nhận được hình ảnh.' },
        { sender: 'customer', text: 'Mình muốn đổi sang mẫu to hơn chút bạn ạ', hasMedia: true },
        { sender: 'tiktok_bot', text: 'Chúng tôi hiểu bạn muốn đổi...' },
        { sender: 'tiktok_bot', text: 'Sau khi có đơn...' },
        { sender: 'tiktok_bot', text: 'Tôi đã nhận được hình ảnh.' },
        { sender: 'customer', text: 'Mình muốn đổi sang size xl ạ', hasMedia: true },
        { sender: 'tiktok_bot', text: 'Chúng tôi hiểu bạn muốn đổi sang size XL ạ.' },
        { sender: 'tiktok_bot', text: 'Sau khi có Order ID...' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'tiktok_bot', text: 'Tôi đã nhận được hình ảnh.' },
        { sender: 'customer', text: 'Mình có thể đổi size lớn hơn k bạn\nOrder id là đây đúng k shop', hasMedia: true },
      ],
    },
    check: (res) => res.action === 'reply' && /đổi size thành công/i.test(res.replyText) && !/xin ảnh|gửi ảnh|chụp cận/i.test(res.replyText),
  },
  {
    name: 'huykenny1102 (Ảnh 2): Đã chốt đổi size thành công, khách nhắn "Sz s ạ" -> KHÔNG báo chưa nhận được hàng',
    input: {
      lastCustomerMessage: 'Sz s ạ',
      orderContext: 'Đơn #587316587205592816 | Trạng thái: Đang trung chuyển',
      messages: [
        { sender: 'customer', text: 'Phải đổi sz s ạ sz m em dg nhận k vừa dài quá' },
        { sender: 'shop', text: 'Dạ, shop đã hỗ trợ đổi size thành công cho mình rồi ạ, hiện tại bộ phận xử lý đổi trả...' },
        { sender: 'customer', text: 'Sz s ạ' },
      ],
    },
    check: (res) => res.action === 'reply' && /ghi nhận đổi sang size S/i.test(res.replyText) && !/chưa nhận được hàng/i.test(res.replyText),
  },
  {
    name: 'phi.long.v45: Shop xin ảnh tem mác -> khách gửi [ảnh] + "dây shop" + "size s đó ạ" -> chốt đổi size (KHÔNG kêu hoàn hàng)',
    input: {
      lastCustomerMessage: 'size s đó ạ',
      hasMediaOnly: false,
      hasTrailingMedia: false,
      orderContext: 'Đơn #587316587205599999 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác nhé ạ!' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'customer', text: 'dây shop' },
        { sender: 'customer', text: 'size s đó ạ' },
      ],
    },
    check: (res) =>
      res.action === 'reply' &&
      res.ruleName === 'Policy: Xác nhận đổi size' &&
      /không cần thao tác hoàn hàng/i.test(res.replyText),
  },
  {
    name: 'Khách nhắn nhiều tin: "shop ơi tôi muốn đổi" + "sai m mà to như xl ấy mặc sao được" -> xin ảnh tem mác (KHÔNG hỏi đặt trên live)',
    input: {
      lastCustomerMessage: 'sai m mà to như xl ấy mặc sao được',
      orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'customer', text: 'tôi muốn đổi' },
        { sender: 'customer', text: 'shop ơi tôi muốn đổi' },
        { sender: 'customer', text: 'sai m mà to như xl ấy mặc sao được' },
      ],
    },
    check: (res) =>
      res.action === 'reply' &&
      /15 ngày/i.test(res.replyText) &&
      /nguyên tem mác/i.test(res.replyText) &&
      !/live/i.test(res.replyText),
  },
  {
    name: 'daudau2795 (nhiều đơn, chưa rõ đơn nào): khách xin đổi size -> hỏi mã đơn hàng (Order ID)',
    input: {
      lastCustomerMessage: 'em muốn đổi size ạ',
      orderContext: [
        'Đơn #587534841671223102 | Trạng thái: Đã giao hàng | Ngày: 03/12/2026 02:21:29 | SP: Quần Dài Nam Đen Loca Brand | Phân loại: Màu Be, M | Hoàn tiền: Không có lịch sử',
        'Đơn #586859286445393726 | Trạng thái: Đã hoàn thành | Ngày: 29/10/2026 23:26:19 | SP: Quần Dài Nam Đen Loca Brand | Phân loại: Màu Đen, L | Hoàn tiền: Không có lịch sử',
      ].join('\n'),
    },
    check: (res) => res.action === 'reply' && /mã đơn hàng/i.test(res.replyText),
  },
  {
    name: 'daudau2795 (đơn cũ > 15 ngày): khách gửi mã #586859286445393726 (29/10/2026) -> Handoff kiểm tra ngày giao thực tế',
    input: {
      lastCustomerMessage: 'đơn #586859286445393726 size XL ạ',
      orderContext: [
        'Đơn #587534841671223102 | Trạng thái: Đã giao hàng | Ngày: 03/12/2026 02:21:29 | SP: Quần Dài Nam Đen Loca Brand | Phân loại: Màu Be, M | Hoàn tiền: Không có lịch sử',
        'Đơn #586859286445393726 | Trạng thái: Đã hoàn thành | Ngày: 29/10/2026 23:26:19 | SP: Quần Dài Nam Đen Loca Brand | Phân loại: Màu Đen, L | Hoàn tiền: Không có lịch sử',
      ].join('\n'),
      messages: [
        { sender: 'shop', text: 'Mình vui lòng gửi ảnh sản phẩm còn nguyên tem mác để shop hỗ trợ đổi size nha.' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'customer', text: 'đơn #586859286445393726 size XL ạ' },
      ],
    },
    check: (res) => res.action === 'handoff' && /586859286445393726/.test(res.reason) && /15 ngày/i.test(res.reason),
  },
  {
    name: 'Đơn đã có Yêu cầu hoàn tiền đã hoàn tất -> Handoff nhân viên kiểm tra',
    input: {
      lastCustomerMessage: 'đơn #586859519042488126 đổi sang size M ạ',
      orderContext:
        'Đơn #586859519042488126 | Trạng thái: Đã hoàn thành | Ngày: 03/12/2026 23:45:50 | SP: Áo Phông AP1 | Phân loại: Màu Đen, L | Hoàn tiền: Yêu cầu hoàn tiền đã hoàn tất',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng gửi ảnh sản phẩm còn nguyên tem mác để shop hỗ trợ đổi size nha.' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'customer', text: 'đơn #586859519042488126 đổi sang size M ạ' },
      ],
    },
    check: (res) => res.action === 'handoff' && /Trả hàng\/hoàn tiền/i.test(res.reason),
  },
  {
    name: 'Đã chốt đổi size thành công -> khách hỏi "đợi ship lấy hàng hay hoàn tiền đặt đơn khác ạ" -> giải thích đổi 1-1 với shipper (KHÔNG kêu hoàn hàng)',
    input: {
      lastCustomerMessage: 'Bây h đợi ship lên lấy hàng r hàng về bên đó thì b mới gửi đơn khác lên đây đúng k ạ hay hoàn tiền về cho mình mình đặt đơn khác ạ',
      orderContext: 'Đơn #587590702162740411 | Trạng thái: Đã giao',
      messages: [
        { sender: 'shop', text: 'Dạ, shop đã hỗ trợ đổi size thành công cho mình rồi ạ, mình vui lòng đợi đơn hàng mới ship giao và đổi trả nhận sản phẩm size mới lại và không cần thao tác hoàn hàng.' },
        { sender: 'customer', text: 'Bây h đợi ship lên lấy hàng r hàng về bên đó thì b mới gửi đơn khác lên đây đúng k ạ hay hoàn tiền về cho mình mình đặt đơn khác ạ' },
      ],
    },
    check: (res) =>
      res.action === 'reply' &&
      /không cần hoàn hàng/i.test(res.replyText) &&
      /đổi trực tiếp 1-1/i.test(res.replyText) &&
      res.ruleId !== 'rule-refund',
  },
  {
    name: 'hyen5866: Khách gửi video + "lí do là tay áo bị lỗi na" sau khi đã hỏi size -> xử lý hàng lỗi miễn phí (KHÔNG lặp lại hỏi size)',
    input: {
      lastCustomerMessage: 'lí do là tay áo bị lỗi na',
      orderContext: 'Đơn #587590702162799999 | Trạng thái: Đã giao',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh sản phẩm còn nguyên tem mác ạ.' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'shop', text: 'Dạ shop đã nhận được ảnh rồi ạ. Bạn muốn đổi sang size gì để shop hỗ trợ mình nhé ạ?' },
        { sender: 'customer', text: 'lí do là tay áo bị lỗi na' },
      ],
    },
    check: (res) =>
      res.action === 'reply' &&
      res.ruleId === 'rule-defect-wrong-item' &&
      /KHÔNG mất phí đổi/i.test(res.replyText) &&
      !/đổi sang size gì/i.test(res.replyText),
  },
  {
    name: 'Câu hỏi dài có kèm "cảm ơn shop" -> KHÔNG trả lời nhầm rule cảm ơn 5 sao',
    input: {
      lastCustomerMessage: 'Áo này giặt máy có bị xù lông hay ra màu không ạ, cảm ơn shop',
    },
    check: (res) => res.action === 'skip' && res.reason === 'no_rule_and_no_ai',
  },
  {
    name: 'Nhân viên gõ tay "ok shop đã lên đơn đổi cho bạn rồi nhé" + khách hỏi "Sz M ạ" -> nhận diện đã chốt đổi size',
    input: {
      lastCustomerMessage: 'Sz M ạ',
      orderContext: 'Đơn #587590702162799999 | Trạng thái: Đã giao',
      messages: [
        { sender: 'shop', text: 'ok shop đã lên đơn đổi cho bạn rồi nhé' },
        { sender: 'customer', text: 'Sz M ạ' },
      ],
    },
    check: (res) => res.action === 'reply' && /đã ghi nhận đổi sang size M/i.test(res.replyText),
  },
  {
    name: 'ngoclong280212: Đã xin ảnh -> khách gửi ảnh + "mua size m mà gửi s" -> KHÔNG chốt nhầm đổi size thành công',
    input: {
      lastCustomerMessage: 'mua size m mà gửi s',
      orderContext: 'Đơn #587663026205984566 | Phân loại: Màu Đen, S (50kg - 59kg)',
      messages: [
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh sản phẩm còn nguyên tem mác ạ' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'customer', text: 'tớ mua size mà shop' },
        { sender: 'customer', text: 'mua size m mà gửi s' },
      ],
    },
    check: (res) => res.action === 'skip' && res.reason === 'no_rule_and_no_ai',
  },
  {
    name: 'buidoivinhlong31823: Đơn đã là size S -> khách nói "Của em thấy trên áo dag là size S rồi ạ" -> báo S nhỏ nhất (KHÔNG chốt đổi size thành công)',
    input: {
      lastCustomerMessage: 'Của em thấy trên áo dag là size S rồi ạ',
      orderContext: 'Đơn #587690559623300539 | Phân loại: Màu Đen, S (50kg - 60kg) | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'shop', text: 'Bạn gửi giúp shop xin ảnh sản phẩm còn nguyên tem mác để shop hỗ trợ mình nhé!' },
        { sender: 'customer', text: 'Còn size nhỏ hơn nữa ạ' },
        { sender: 'shop', text: 'Dạ bạn nhắn giúp shop chính xác tên size bạn muốn đổi (S, M, L hay XL) để shop chốt hỗ trợ đổi size cho mình luôn nhé ạ!' },
        { sender: 'customer', text: 'Của em thấy trên áo dag là size S rồi ạ' },
      ],
    },
    check: (res) =>
      res.action === 'reply' &&
      /size S.*nhỏ nhất/i.test(res.replyText) &&
      !/đổi size thành công/i.test(res.replyText),
  },
  {
    name: 'Câu hỏi ngoài kịch bản: "Chất vải này giặt máy có bị ra màu không ạ?" -> đẩy sang AI',
    input: { lastCustomerMessage: 'Chất vải này giặt máy có bị ra màu không ạ?' },
    check: (res) => res.action === 'skip' && res.reason === 'no_rule_and_no_ai',
  },
];

let passed = 0;
for (const tc of EVAL_CASES) {
  const res = await runOfflinePipeline(tc.input);
  try {
    assert.ok(tc.check(res), `Failed "${tc.name}": got ${JSON.stringify(res)}`);
    console.log(`PASS: ${tc.name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL: ${tc.name} -> ${err.message}`);
    process.exitCode = 1;
  }
}

console.log(`\nEval Summary: ${passed}/${EVAL_CASES.length} scenarios passed.`);
