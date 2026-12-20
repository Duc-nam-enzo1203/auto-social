import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeText,
  evaluateHandoff,
  matchRule,
  computeMessageHash,
} from '../src/shared/rules-engine.js';
import {
  buildSystemInstruction,
  buildConversationPrompt,
  extractExchangeWithGemini,
  generateGeminiReply,
  maskSensitivePii,
  parseGeminiApiKeys,
  testGeminiConnection,
} from '../src/shared/gemini-client.js';
import {
  stripDiacritics,
  parseKnowledgeDocument,
  searchKnowledgeBase,
} from '../src/shared/local-kb.js';
import {
  parseBodyMetrics,
  detectProductChart,
  adviseSize,
} from '../src/shared/size-advisor.js';
import { enforceChannelPolicy } from '../src/shared/policy-guard.js';
import { extractOrderDetails } from '../src/shared/order-advisor.js';
import { testSheetConnection, checkExistingOrder, appendOrderToSheet, normalizeVnPhone } from '../src/shared/sheet-client.js';
import {
  listPendingReviews,
  markReviewResultOnSheet,
  buildReviewOutreachMessage,
  parseManualOrderIds,
} from '../src/shared/review-client.js';
import { testBackendConnection, syncOrderToBackend, searchBackendProducts } from '../src/shared/backend-client.js';
import { adviseJtOrder, normalizeJtStatus } from '../src/shared/jt-advisor.js';
import { selectProductImagesForReply } from '../src/shared/pipeline.js';
import { applyExchangeColorAndSize, pickMatchingOrderItemSpec, pickMatchingOrderItemSpecs, runConversationPipeline } from '../src/shared/pipeline.js';
import {
  extractStylePairs,
  mergeLearnedExamples,
  findLearnedReply,
  summarizeStyleProfile,
} from '../src/shared/style-learner.js';
import {
  detectPolicyViolation,
  enforceTikTokPolicy,
  SAFE_POLICY_FALLBACK_REPLY,
} from '../src/shared/policy-guard.js';
import { adviseOrderStatus } from '../src/shared/order-advisor.js';
import { DEFAULT_KB_DOCS } from '../src/shared/default-kb.js';
import { DEFAULT_RULES, DEFAULT_SETTINGS } from '../src/shared/constants.js';

test('normalizeText trims, lowercases, and collapses spaces', () => {
  assert.equal(normalizeText('  Xin   Chào   Shop  '), 'xin chào shop');
  assert.equal(normalizeText(''), '');
});

test('evaluateHandoff detects sensitive keywords and media-only messages', () => {
  const kwResult = evaluateHandoff({
    lastMessageText: 'Shop ơi lừa đảo mình muốn Khiếu Nại',
    hasMediaOnly: false,
    handoffKeywords: DEFAULT_SETTINGS.handoffKeywords,
    handoffOnMediaOnly: true,
  });
  assert.equal(kwResult.shouldHandoff, true);
  assert.match(kwResult.reason, /lừa đảo|khiếu nại/i);

  const mediaResult = evaluateHandoff({
    lastMessageText: '',
    hasMediaOnly: true,
    handoffKeywords: DEFAULT_SETTINGS.handoffKeywords,
    handoffOnMediaOnly: true,
  });
  assert.equal(mediaResult.shouldHandoff, true);

  const safeResult = evaluateHandoff({
    lastMessageText: 'Áo này size M còn hàng không shop?',
    hasMediaOnly: false,
    handoffKeywords: DEFAULT_SETTINGS.handoffKeywords,
    handoffOnMediaOnly: true,
  });
  assert.equal(safeResult.shouldHandoff, false);
});

test('matchRule respects priority, matchType, and ignores disabled/invalid rules', () => {
  const customRules = [
    ...DEFAULT_RULES,
    {
      id: 'rule-disabled',
      name: 'Disabled',
      enabled: false,
      matchType: 'contains',
      keywords: ['còn hàng'],
      reply: 'Should not match',
      priority: 1,
    },
    {
      id: 'rule-regex',
      name: 'Hỏi size theo cân nặng',
      enabled: true,
      matchType: 'regex',
      keywords: ['\\b\\d{2,3}\\s?kg\\b'],
      reply: 'Anh/chị cho em xin thêm chiều cao để tư vấn chuẩn size nhé!',
      priority: 5,
    },
    {
      id: 'rule-bad-regex',
      name: 'Invalid regex',
      enabled: true,
      matchType: 'regex',
      keywords: ['[unclosed'],
      reply: 'Never',
      priority: 1,
    },
  ];

  const greeting = matchRule('Hi shop ơi', customRules);
  assert.equal(greeting.matched, true);
  assert.equal(greeting.rule.id, 'rule-greeting');

  const weight = matchRule('Mình 65kg mặc vừa không?', customRules);
  assert.equal(weight.matched, true);
  assert.equal(weight.rule.id, 'rule-regex');

  const noMatch = matchRule('Chất liệu vải này có bị nhăn khi giặt máy không?', customRules);
  assert.equal(noMatch.matched, false);
});

test('computeMessageHash is deterministic and distinct for different messages', () => {
  const h1 = computeMessageHash('conv1::hello');
  const h2 = computeMessageHash('conv1::hello');
  const h3 = computeMessageHash('conv1::bye');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('buildSystemInstruction and buildConversationPrompt include shop and product context', () => {
  const sys = buildSystemInstruction({
    shopName: 'Sergio Store',
    shopPrompt: 'Tư vấn nhiệt tình',
    shopFaq: 'Freeship đơn từ 99k',
  });
  assert.match(sys, /Sergio Store/);
  assert.match(sys, /Freeship đơn từ 99k/);

  const prompt = buildConversationPrompt({
    customerName: 'Minh',
    productContext: 'Áo thun Cotton 199k',
    orderContext: 'Đơn #12345 - Đang giao',
    messages: [
      { sender: 'customer', text: 'Áo này co giãn không?' },
      { sender: 'shop', text: 'Dạ có co giãn nhẹ ạ.' },
      { sender: 'customer', text: 'Mặc mùa hè mát không?' },
    ],
  });
  assert.match(prompt, /Áo thun Cotton 199k/);
  assert.match(prompt, /Đơn #12345/);
  assert.match(prompt, /Khách: Mặc mùa hè mát không\?/);
});

test('generateGeminiReply calls v1beta generateContent with x-goog-api-key and parses JSON', async () => {
  let capturedUrl = '';
  let capturedHeaders = {};
  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedHeaders = init.headers;
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    shouldHandoff: false,
                    handoffReason: '',
                    confidence: 'high',
                    reply: 'Dạ áo chất cotton 100% thấm hút mồ hôi, mặc mùa hè rất mát ạ!',
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const result = await generateGeminiReply({
    apiKey: 'AIzaTestKey123',
    model: 'gemini-3.8-flash',
    settings: DEFAULT_SETTINGS,
    conversation: {
      customerName: 'Lan',
      messages: [{ sender: 'customer', text: 'Áo này mặc mát không shop?' }],
    },
    fetchImpl: mockFetch,
  });

  assert.equal(
    capturedUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
  );
  assert.equal(capturedHeaders['x-goog-api-key'], 'AIzaTestKey123');
  assert.equal(result.shouldHandoff, false);
  assert.equal(result.confidence, 'high');
  assert.match(result.reply, /cotton/i);
});

test('generateGeminiReply retries on 503 and falls back to gemini-3.8-flash-lite', async () => {
  const calledUrls = [];
  const mockFetch = async (url) => {
    calledUrls.push(url);
    if (url.includes('gemini-3.8-flash:generateContent')) {
      return { ok: false, status: 503, text: async () => 'UNAVAILABLE' };
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    shouldHandoff: false,
                    handoffReason: '',
                    confidence: 'high',
                    reply: 'Dạ shop hỗ trợ ngay ạ!',
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const result = await generateGeminiReply({
    apiKey: 'AIzaTestKey123',
    model: 'gemini-3.8-flash',
    settings: DEFAULT_SETTINGS,
    conversation: {
      customerName: 'An',
      messages: [{ sender: 'customer', text: 'Shop ơi tư vấn giúp em' }],
    },
    fetchImpl: mockFetch,
    sleepImpl: async () => { },
  });

  assert.equal(calledUrls.length, 4); // 3 attempts on primary + 1 on fallback
  assert.match(calledUrls[3], /gemini-3\.8-flash-lite:generateContent/);
  assert.equal(result.reply, 'Dạ shop hỗ trợ ngay ạ!');
});

test('local-kb parses Q&A, CSV, JSON and answers diacritic-insensitive Vietnamese queries', () => {
  assert.equal(stripDiacritics('Đổi size áo được không?'), 'doi size ao duoc khong');

  const qaText = `Hỏi: Áo sweater có những size nào?
Đáp: Dạ áo sweater có size M (dưới 60kg), L (61-70kg), XL (71-82kg) ạ!

Hỏi: Quần jean có co giãn không?
Đáp: Dạ quần jean chất denim co giãn nhẹ mặc rất thoải mái ạ.`;

  const qaChunks = parseKnowledgeDocument(qaText, 'faq.txt');
  assert.equal(qaChunks.length, 2);

  const csvChunks = parseKnowledgeDocument(
    'cau hoi,cau tra loi\n"Bao lâu nhận hàng","Nội thành 1-2 ngày, tỉnh 3-5 ngày ạ"',
    'ship.csv'
  );
  assert.equal(csvChunks.length, 1);

  const jsonChunks = parseKnowledgeDocument(
    JSON.stringify([{ question: 'Chất liệu vải', answer: 'Cotton 100% thấm hút mồ hôi ạ' }]),
    'info.json'
  );
  assert.equal(jsonChunks.length, 1);

  const allChunks = [...qaChunks, ...csvChunks, ...jsonChunks];

  // Diacritic-free query should still match!
  const res1 = searchKnowledgeBase('ao sweater co size nao vay shop', allChunks, {
    productContext: 'Áo Sweater Dream Tears',
  });
  assert.equal(res1.matched, true);
  assert.match(res1.answer, /61-70kg/);

  const res2 = searchKnowledgeBase('chat lieu vai gi vay', allChunks);
  assert.equal(res2.matched, true);
  assert.match(res2.answer, /Cotton 100%/);

  const unrelated = searchKnowledgeBase('thời tiết hôm nay thế nào', allChunks);
  assert.equal(unrelated.matched, false);
});

test('size-advisor parses height/weight and recommends Dream Tears sizes from images', () => {
  assert.deepEqual(parseBodyMetrics('Mình cao 1m72 nặng 65kg'), { heightCm: 172, weightKg: 65 });
  assert.deepEqual(parseBodyMetrics('1m7 55 cân'), { heightCm: 170, weightKg: 55 });
  assert.deepEqual(parseBodyMetrics('m78 68kg nên mặc size gì'), { heightCm: 178, weightKg: 68 });

  assert.equal(detectProductChart('Áo hoodie mặc size nào?').id, 'hoodie');
  assert.equal(detectProductChart('Mình 65kg mặc vừa ko?', 'Quần Dài Cargo Dream Tears').id, 'cargo');

  const tshirtRes = adviseSize('Mình 1m71 65kg mặc áo T-Shirt size nào?');
  assert.equal(tshirtRes.matched, true);
  assert.match(tshirtRes.reply, /size M/i);

  const hoodieRes = adviseSize('75kg 1m75 mặc vừa không?', 'Áo Hoodie Dream Tears');
  assert.equal(hoodieRes.matched, true);
  assert.match(hoodieRes.reply, /size XL/i);

  const chartOnlyRes = adviseSize('Cho mình xem bảng size quần short gió');
  assert.equal(chartOnlyRes.matched, true);
  assert.match(chartOnlyRes.reply, /50 - 59kg/);

  // Exchange requests should NOT be intercepted by size-advisor
  const exchangeRes = adviseSize('Mình muốn đổi size áo vì mặc hơi chật');
  assert.equal(exchangeRes.matched, false);
});

test('Dream Tears DEFAULT_RULES and DEFAULT_KB_DOCS match documents.md scenarios', () => {
  const koc = matchRule('Shop ơi mình là KOC muốn xin mẫu review ạ', DEFAULT_RULES);
  assert.equal(koc.matched, true);
  assert.match(koc.reply, /duyệt KOC/);

  const cancel = matchRule('Cho mình hủy đơn hàng vừa đặt với', DEFAULT_RULES);
  assert.equal(cancel.matched, true);
  assert.match(cancel.reply, /từ chối nhận/);

  const refund = matchRule('Mình muốn hoàn hàng hoàn tiền', DEFAULT_RULES);
  assert.equal(refund.matched, true);
  assert.match(refund.reply, /Đổi ý/);

  const noTag = matchRule('Áo mình cắt tag mất rồi có đổi được không?', DEFAULT_RULES);
  assert.equal(noTag.matched, true);
  assert.match(noTag.reply, /không thể hỗ trợ đổi hàng/);

  const allDefaultChunks = DEFAULT_KB_DOCS.flatMap((d) =>
    d.chunks.map((c) => ({ ...c, docName: d.name }))
  );
  const kbResult = searchKnowledgeBase('minh muon doi dia chi nhan hang sau khi dat', allDefaultChunks);
  assert.equal(kbResult.matched, true);
  assert.match(kbResult.answer, /không thể hỗ trợ thay đổi thông tin/i);

  const thanks = matchRule('Thanks shop nha', DEFAULT_RULES);
  assert.equal(thanks.matched, true);
  assert.match(thanks.reply, /ĐÁNH GIÁ 5⭐ ĐỂ NHẬN VOUCHER 10K/);

  // Regression: "4 hôm rồi" must NOT falsely match exchange-no-tag in Local KB
  const shortDelayKb = searchKnowledgeBase('4 hôm rồi', allDefaultChunks, {
    productContext: 'Quần Dài Kaki Nam Đen Dream Tears',
    minScore: 0.45,
  });
  assert.equal(shortDelayKb.matched, false);

  // Regression: "hàng thì chưa tới" should match urge-shipping, NOT change-before-receive
  const urge = matchRule('4 hôm rồi\nhàng thì chưa tới', DEFAULT_RULES);
  assert.equal(urge.matched, true);
  assert.equal(urge.rule.id, 'rule-urge-shipping');
});

test('style-learner extracts, deduplicates, and matches learned staff replies', () => {
  const msgs = [
    { sender: 'customer', text: 'Áo này giặt máy có bị xù lông không shop?' },
    { sender: 'shop', text: 'Dạ mình lộn trái áo khi giặt máy để giữ form đẹp nhất nha!' },
    { sender: 'customer', text: 'Ok thanks shop' },
  ];
  const pairs = extractStylePairs(msgs);
  assert.equal(pairs.length, 1);
  assert.match(pairs[0].shop, /lộn trái áo/);

  const merged = mergeLearnedExamples([], pairs);
  const mergedDup = mergeLearnedExamples(merged, pairs);
  assert.equal(mergedDup.length, 1);

  const found = findLearnedReply('Áo này giặt máy có bị xù không?', mergedDup, 0.65);
  assert.equal(found.matched, true);
  assert.match(found.answer, /lộn trái áo/);

  const profile = summarizeStyleProfile([{ customer: 'Đặt trên live?', shop: 'vậy không mất ship nha' }]);
  assert.match(profile, /ngắn gọn/i);
  assert.match(profile, /nha/);
});

test('maskSensitivePii redacts Vietnamese phone numbers, emails, CCCD, and addresses', () => {
  const masked = maskSensitivePii('Gửi về 0912345678 hoặc test@gmail.com, CCCD 001234567890, Phường Bến Nghé, Quận 1');
  assert.match(masked, /\[SĐT\]/);
  assert.match(masked, /\[EMAIL\]/);
  assert.match(masked, /\[CCCD\]/);
  assert.match(masked, /\[ĐỊA CHỈ\]/);
});

test('generateGeminiReply attaches inlineData for customer imageUrls (Gemini Vision)', async () => {
  let capturedParts = [];
  const mockFetch = async (url, init) => {
    if (url === 'https://example.com/tag.jpg') {
      return {
        ok: true,
        headers: { get: () => 'image/jpeg' },
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      };
    }
    capturedParts = JSON.parse(init.body).contents[0].parts;
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    shouldHandoff: false,
                    handoffReason: '',
                    confidence: 'high',
                    reply: 'Dạ shop thấy sản phẩm còn nguyên tem mác ạ, bạn muốn đổi sang size gì?',
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const res = await generateGeminiReply({
    apiKey: 'AIzaTestKey123',
    model: 'gemini-3.8-flash',
    settings: DEFAULT_SETTINGS,
    conversation: {
      customerName: 'Khách',
      messages: [{ sender: 'customer', text: 'Đây ạ' }],
      imageUrls: ['https://example.com/tag.jpg'],
    },
    fetchImpl: mockFetch,
  });

  assert.equal(capturedParts.length, 2);
  assert.equal(capturedParts[1].inlineData.mimeType, 'image/jpeg');
  assert.match(res.reply, /nguyên tem mác/);
});

test('policy-guard blocks phone numbers, physical addresses, and off-platform contacts', () => {
  assert.equal(detectPolicyViolation('Gọi 0912.345.678 nhé').safe, false);
  assert.equal(detectPolicyViolation('Nhắn Zalo giúp shop nha').safe, false);
  assert.equal(detectPolicyViolation('Địa chỉ: 123 Nguyễn Trãi, Quận 1').safe, false);
  assert.equal(detectPolicyViolation('Dạ áo size M mặc vừa đẹp ạ!').safe, true);

  const phoneSanitized = enforceTikTokPolicy('Shop hỗ trợ qua 0987 654 321 ạ');
  assert.doesNotMatch(phoneSanitized.replyText, /0987/);

  const flaggedWordsSanitized = enforceTikTokPolicy(
    'Dạ vâng ạ, mình chú ý điện thoại để shipper liên hệ giao hàng cho mình nhé.'
  );
  assert.equal(flaggedWordsSanitized.allowed, false);
  assert.equal(flaggedWordsSanitized.replyText, SAFE_POLICY_FALLBACK_REPLY);
  assert.doesNotMatch(flaggedWordsSanitized.replyText, /điện thoại|shipper|liên hệ|địa chỉ/i);

  // Unicode boundary check specifically for "liên hệ"
  assert.equal(detectPolicyViolation('Bạn liên hệ lại shop nha').safe, false);
  const lienHeSanitized = enforceTikTokPolicy('Bạn liên hệ lại shop để được hỗ trợ nha');
  assert.equal(lienHeSanitized.allowed, true);
  assert.equal(lienHeSanitized.replyText, 'Bạn nhắn lại shop để được hỗ trợ nha');
  assert.doesNotMatch(lienHeSanitized.replyText, /liên hệ/i);

  // Long message containing "cảm ơn" should not trigger short rule-thanks
  const longThanks = matchRule('Cảm ơn shop đã tư vấn nhưng cho mình hỏi áo này giặt máy được không ạ?', DEFAULT_RULES);
  assert.equal(longThanks.matched, false);

  const zaloBlocked = enforceTikTokPolicy('Bạn nhắn qua Zalo 0912345678 nhé');
  assert.equal(zaloBlocked.allowed, false);
  assert.equal(zaloBlocked.replyText, SAFE_POLICY_FALLBACK_REPLY);

  const askPhoneRule = matchRule('Shop cho xin sđt hoặc địa chỉ shop với ạ', DEFAULT_RULES);
  assert.equal(askPhoneRule.matched, true);
  assert.equal(askPhoneRule.rule.id, 'rule-no-offplatform');
});

test('order-advisor checks Đang trung chuyển / Đang chờ lấy hàng vs Đã giao hàng (đơn đổi vs đơn sàn)', () => {
  const inTransit = adviseOrderStatus({
    lastCustomerMessage: 'Tôi cần nó sớm hơn',
    orderContext: 'Đơn #587435554260682340 | Trạng thái: Đang trung chuyển | Ngày: 28/11/2026 13:36:03',
    messages: [{ sender: 'customer', text: 'Tôi cần nó sớm hơn' }],
  });
  assert.equal(inTransit.matched, true);
  assert.match(inTransit.reply, /Dự kiến giao hàng/);

  const deliveredExchange = adviseOrderStatus({
    lastCustomerMessage: 'Tôi cần nó sớm hơn',
    orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng',
    messages: [
      { sender: 'shop', text: 'Dạ, shop đã hỗ trợ đổi size thành công cho mình rồi ạ...' },
      { sender: 'customer', text: 'Tôi cần nó sớm hơn' },
    ],
  });
  assert.equal(deliveredExchange.matched, true);
  assert.match(deliveredExchange.reply, /đơn đổi size.*đang vận chuyển/i);

  const deliveredRegular = adviseOrderStatus({
    lastCustomerMessage: 'Sao chưa nhận được hàng vậy shop?',
    orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng',
    messages: [{ sender: 'customer', text: 'Sao chưa nhận được hàng vậy shop?' }],
  });
  assert.equal(deliveredRegular.matched, true);
  assert.match(deliveredRegular.reply, /đã giao hàng rồi/i);

  const sysWithKb = buildSystemInstruction(DEFAULT_SETTINGS, [], DEFAULT_KB_DOCS[0].chunks);
  assert.match(sysWithKb, /TÀI LIỆU KIẾN THỨC CỦA SHOP/);
  assert.match(sysWithKb, /KOC/);

  const feeRule = matchRule('Shop ơi đổi size có mất phí ship không ạ?', DEFAULT_RULES);
  assert.equal(feeRule.matched, true);
  assert.equal(feeRule.rule.id, 'rule-exchange-size-fee');
  assert.match(feeRule.reply, /thu phí ship/i);

  const defectRule = matchRule('Shop gửi nhầm mẫu rồi, mình muốn đổi về đúng mẫu ạ', DEFAULT_RULES);
  assert.equal(defectRule.matched, true);
  assert.equal(defectRule.rule.id, 'rule-defect-wrong-item');
  assert.match(defectRule.reply, /KHÔNG mất phí đổi/);
});

test('sheet-client validates URL, checks existing orders, and appends with dedup', async () => {
  const invalid = await testSheetConnection('https://evil.example.com');
  assert.equal(invalid.ok, false);

  const validUrl = 'https://script.google.com/macros/s/abc123/exec';
  const mockFetch = async (url, opts) => {
    if (opts?.method === 'GET') {
      return { ok: true, json: async () => ({ ok: true, sheetName: 'DonHang_DonDoi', rows: 3 }) };
    }
    const body = JSON.parse(opts.body);
    if (body.action === 'checkExisting') {
      return { ok: true, json: async () => ({ ok: true, exists: true, record: { phone: '0901234567' } }) };
    }
    return { ok: true, json: async () => ({ ok: true, created: true, duplicate: false, rowNumber: 5 }) };
  };

  const ping = await testSheetConnection(validUrl, mockFetch);
  assert.equal(ping.ok, true);
  assert.equal(ping.rows, 3);

  const existsRes = await checkExistingOrder(validUrl, { phone: '0901234567' }, mockFetch);
  assert.equal(existsRes.ok, true);
  assert.equal(existsRes.exists, true);

  const appendRes = await appendOrderToSheet(
    validUrl,
    { channel: 'TikTok', orderType: 'Đơn đổi', customerId: 'c1', phone: '0901234567', address: 'Hà Nội' },
    mockFetch
  );
  assert.equal(appendRes.ok, true);
  assert.equal(appendRes.created, true);
});

test('policy-guard enforces strict TikTok rules while allowing Meta phone/address', () => {
  const metaMsg = 'Bạn cho shop xin số điện thoại và địa chỉ để lên đơn ạ!';
  const tiktokCheck = enforceChannelPolicy(metaMsg, 'tiktok');
  assert.equal(tiktokCheck.allowed, false);

  const metaCheck = enforceChannelPolicy(metaMsg, 'meta');
  assert.equal(metaCheck.allowed, true);
  assert.equal(metaCheck.replyText, metaMsg);
});

test('jt-advisor normalizes J&T status and triggers Handoff on ambiguity or expired session', () => {
  assert.equal(normalizeJtStatus('Đã ký nhận'), 'Đã giao thành công');

  const single = adviseJtOrder({
    found: true,
    orderCount: 1,
    trackingId: 'JT8499001122',
    status: 'Đang trung chuyển',
    updatedAt: '2026-12-04 10:00',
  });
  assert.equal(single.matched, true);
  assert.equal(single.action, 'reply');
  assert.match(single.replyText, /JT8499001122/);

  const multi = adviseJtOrder({ found: false, ambiguous: true, orderCount: 3 });
  assert.equal(multi.action, 'handoff');
  assert.match(multi.handoffReason, /3 đơn J&T/);

  const expired = adviseJtOrder({ found: false, authError: true });
  assert.equal(expired.action, 'handoff');
  assert.match(expired.handoffReason, /hết phiên/);
});

test('extractOrderDetails parses orderId, itemSpec, size, and color', () => {
  const details = extractOrderDetails(
    'Đơn #587417760817973246 | Trạng thái: Đã giao hàng | SP: Áo Hoodie Dream Tears, Màu: Đen, Size: L'
  );
  assert.equal(details.orderId, '587417760817973246');
  assert.equal(details.size, 'L');
  assert.equal(details.color, 'Đen');
});

test('pipeline integrates TikTok exchange Sheet sync, J&T lookup, and Meta order capture', async () => {
  let savedRow = null;
  const tiktokExchange = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'conv-tk-1',
      customerId: 'buyer-99',
      customerName: 'Nguyễn A',
      phone: '0912345678',
      address: '12 Nguyễn Trãi, Hà Nội',
      orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng | SP: Áo T-Shirt, Màu: Trắng, Size: M',
      messages: [
        { sender: 'shop', text: 'Bạn muốn đổi sang size gì ạ?' },
        { sender: 'customer', text: 'Đổi sang size L ạ' },
      ],
      lastCustomerMessage: 'Đổi sang size L ạ',
    },
    settings: { ...DEFAULT_SETTINGS, mode: 'copilot' },
    syncOrderToSheet: async (row) => {
      savedRow = row;
      return { ok: true, created: true };
    },
  });
  assert.equal(tiktokExchange.action, 'reply');
  assert.equal(savedRow?.channel, 'TikTok');
  assert.equal(savedRow?.phone, '0912345678');
  assert.equal(savedRow?.platformOrderId, '587417760817973246');

  const jtReply = await runConversationPipeline({
    payload: {
      channel: 'meta',
      conversationId: 'meta-1',
      customerName: 'Trần B',
      phone: '0988777666',
      messages: [{ sender: 'customer', text: 'Đơn của mình đi đến đâu rồi shop?' }],
      lastCustomerMessage: 'Đơn của mình đi đến đâu rồi shop?',
    },
    settings: { ...DEFAULT_SETTINGS, mode: 'copilot' },
    lookupJtOrder: async () => ({
      found: true,
      orderCount: 1,
      trackingId: 'JT1234567890',
      status: 'Đang giao hàng',
    }),
  });
  assert.equal(jtReply.action, 'reply');
  assert.match(jtReply.replyText, /JT1234567890/);

  let metaSaved = null;
  const metaCapture = await runConversationPipeline({
    payload: {
      channel: 'meta',
      conversationId: 'meta-2',
      customerId: 'fb-555',
      customerName: 'Lê C',
      messages: [
        { sender: 'customer', text: 'Cho mình đặt 1 áo hoodie đen size L' },
        { sender: 'shop', text: 'Dạ bạn cho shop xin SĐT và địa chỉ nhận hàng nhé!' },
        { sender: 'customer', text: '0909111222 địa chỉ 45 Lê Lợi, Quận 1, TP.HCM' },
      ],
      lastCustomerMessage: '0909111222 địa chỉ 45 Lê Lợi, Quận 1, TP.HCM',
    },
    settings: { ...DEFAULT_SETTINGS, mode: 'copilot' },
    syncOrderToSheet: async (row) => {
      metaSaved = row;
      return { ok: true, created: true };
    },
  });
  assert.equal(metaCapture.action, 'reply');
  assert.equal(metaSaved?.channel, 'Meta');
  assert.equal(metaSaved?.orderType, 'Đơn mới');
  assert.equal(metaSaved?.phone, '0909111222');
});

test('backend-client tests health, searches products, and syncs orders', async () => {
  const invalid = await testBackendConnection('ftp://bad-url');
  assert.equal(invalid.ok, false);

  const mockFetch = async (url, opts) => {
    assert.equal(opts.headers['x-api-key'], 'secret-123');
    if (url.endsWith('/api/health')) {
      return { ok: true, json: async () => ({ ok: true, productsCount: 7, ordersCount: 2 }) };
    }
    if (url.includes('/api/products')) {
      return {
        ok: true,
        json: async () => ({ ok: true, products: [{ sku: 'DT-TSHIRT', name: 'Áo T-Shirt', colors: 'Đen', sizes: 'S, M' }] }),
      };
    }
    return { ok: true, json: async () => ({ ok: true, created: true, duplicate: false }) };
  };

  const health = await testBackendConnection('http://localhost:3789', 'secret-123', mockFetch);
  assert.equal(health.ok, true);
  assert.equal(health.productsCount, 7);

  const products = await searchBackendProducts('http://localhost:3789', 'secret-123', 'T-Shirt', mockFetch);
  assert.equal(products.length, 1);
  assert.equal(products[0].sku, 'DT-TSHIRT');

  const synced = await syncOrderToBackend(
    'http://localhost:3789',
    'secret-123',
    { channel: 'TikTok', orderType: 'Đơn đổi', phone: '0912345678' },
    mockFetch
  );
  assert.equal(synced.ok, true);
  assert.equal(synced.created, true);
});

test('selectProductImagesForReply picks up to 3 product photos on Meta ad quote and sizeChartUrl on size query', () => {
  const syncedProducts = [
    {
      id: 1,
      sku: 'DTS-LT11',
      name: 'Áo Thun Dài Tay Dream Tears Cao Cấp, Nocturne, MSP : DTS - LT11',
      images: ['https://img.test/1.jpg', 'https://img.test/2.jpg', 'https://img.test/3.jpg', 'https://img.test/4.jpg'],
      sizeChartUrl: 'https://img.test/size-lt11.jpg',
    },
    {
      id: 2,
      sku: 'NORTH-SW',
      name: 'NORTH ATELIER SWEATER | DREAM TEARS',
      images: ['https://img.test/sw1.jpg', 'https://img.test/sw2.jpg', 'https://img.test/sw3.jpg'],
      sizeChartUrl: 'https://img.test/size-sw.jpg',
    },
  ];

  const adImgs = selectProductImagesForReply({
    syncedProducts,
    productContext: '=== SẢN PHẨM TỪ QUẢNG CÁO META ===\nNORTH ATELIER SWEATER | DREAM TEARS®',
    messages: [{ sender: 'customer', text: '.' }],
    lastCustomerMessage: '.',
    replyText: 'Dạ shop chào anh ạ. Mẫu NORTH ATELIER SWEATER giá 390k, FREESHIP ạ.',
  });
  assert.deepEqual(adImgs, ['https://img.test/sw1.jpg', 'https://img.test/sw2.jpg', 'https://img.test/sw3.jpg']);

  const sizeImgs = selectProductImagesForReply({
    syncedProducts,
    productContext: '',
    messages: [
      { sender: 'shop', text: 'Mẫu Nocturne LT11 giá 290k ạ.' },
      { sender: 'customer', text: '1m72 65kg mặc size gì shop?' },
    ],
    lastCustomerMessage: '1m72 65kg mặc size gì shop?',
    replyText: 'Với 1m72 65kg anh mặc size L mẫu Nocturne LT11 là vừa đẹp ạ.',
  });
  assert.deepEqual(sizeImgs, ['https://img.test/size-lt11.jpg', 'https://img.test/1.jpg']);
});

test('pipeline verifies exchange tag photos via Vision (no -> ask tag, unclear -> handoff, yes -> confirm)', async () => {
  const basePayload = {
    channel: 'tiktok',
    conversationId: 'conv-tag-1',
    customerName: 'Khách Tag',
    orderContext: 'Đơn #587417760817973246 | Trạng thái: Đã giao hàng | SP: LT7 - ĐEN - L',
    imageUrls: ['https://img.test/shirt.jpg'],
    messages: [
      { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác nhé ạ!' },
      { sender: 'customer', text: '', hasMedia: true, mediaUrl: 'https://img.test/shirt.jpg' },
      { sender: 'customer', text: 'size s ạ' },
    ],
    lastCustomerMessage: 'size s ạ',
  };
  const aiSettings = { ...DEFAULT_SETTINGS, useGeminiFallback: true, geminiApiKey: 'AIzaTestKey' };

  let sheetCalled = false;
  const noTagRes = await runConversationPipeline({
    payload: basePayload,
    settings: aiSettings,
    verifyTagPhoto: async () => ({ hasTag: 'no', reason: 'Ảnh gấp áo không thấy tem mác' }),
    syncOrderToSheet: async () => {
      sheetCalled = true;
      return { ok: true };
    },
  });
  assert.equal(noTagRes.action, 'reply');
  assert.equal(noTagRes.ruleName, 'Policy: Nhắc chụp rõ tem mác');
  assert.equal(sheetCalled, false);

  const unclearRes = await runConversationPipeline({
    payload: basePayload,
    settings: aiSettings,
    verifyTagPhoto: async () => ({ hasTag: 'unclear', reason: 'Ảnh quá mờ' }),
  });
  assert.equal(unclearRes.action, 'reply');
  assert.equal(unclearRes.shouldStar, true);
  assert.match(unclearRes.replyText, /tem mác/i);

  const yesRes = await runConversationPipeline({
    payload: basePayload,
    settings: aiSettings,
    verifyTagPhoto: async () => ({ hasTag: 'yes', reason: 'Thấy rõ tag giấy Dream Tears' }),
    syncOrderToSheet: async () => {
      sheetCalled = true;
      return { ok: true, created: true };
    },
  });
  assert.equal(yesRes.action, 'reply');
  assert.equal(yesRes.ruleName, 'Policy: Xác nhận đổi size');
  assert.equal(sheetCalled, true);
});

test('review-client lists pending reviews, marks results, and builds policy-safe messages', async () => {
  const sheetUrl = 'https://script.google.com/macros/s/AKfycbTestReviews/exec';
  const mockFetch = async (url, opts) => {
    if (opts?.method === 'GET' && url.includes('action=listReviews')) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          sheetName: 'Đánh giá',
          reviews: [
            {
              rowNumber: 2,
              orderId: '587331850590848297',
              productCode: 'QN4',
              variant: 'Màu Đen, L',
              stars: 2,
              content: '(không ghi)',
              result: 'Chưa làm',
              suggestedMessage:
                '[NHẮN KHÁCH] Dream Tears cảm ơn bạn đã mua hàng. Shop thấy bạn chưa hài lòng với sản phẩm.',
            },
            {
              rowNumber: 3,
              orderId: '587478891834475535',
              result: 'Khách không phản hồi',
              suggestedMessage: '[NHẮN KHÁCH] Dream Tears xin lỗi...',
            },
            {
              rowNumber: 4,
              orderId: '587486719296898373',
              result: 'Chưa làm',
              todo: 'Báo cáo gỡ: ngôn từ thô tục',
              suggestedMessage: '[BÁO CÁO / PHIẾU CSKH] Shop DREAM TEARS đề nghị xem xét gỡ...',
            },
          ],
        }),
      };
    }
    const body = JSON.parse(opts?.body || '{}');
    if (body.action === 'markReviewResult') {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          rowNumber: body.rowNumber,
          result: body.result,
        }),
      };
    }
    return { ok: false, status: 400, json: async () => ({}) };
  };

  const listRes = await listPendingReviews(sheetUrl, {}, mockFetch);
  assert.equal(listRes.ok, true);
  assert.equal(listRes.reviews.length, 1);
  assert.equal(listRes.reviews[0].orderId, '587331850590848297');

  const msgFromSheet = buildReviewOutreachMessage(listRes.reviews[0], 'Dream Tears');
  assert.match(msgFromSheet, /Dream Tears cảm ơn bạn đã mua hàng/);
  assert.ok(!/^\[NHẮN KHÁCH\]/.test(msgFromSheet));
  assert.equal(detectPolicyViolation(msgFromSheet).safe, true);

  const { isOver24Hours } = await import('../src/shared/review-client.js');
  assert.equal(isOver24Hours('7/12/2026', new Date(2026, 11, 8, 9, 0)), true);
  assert.equal(isOver24Hours('8/12/2026', new Date(2026, 11, 8, 20, 0)), false);

  const msgFallback = buildReviewOutreachMessage(
    { orderId: '587511604766869080', productCode: 'LT7', variant: 'Màu Trắng, L', stars: 1, content: 'áo rộng' },
    'Dream Tears'
  );
  assert.match(msgFallback, /1 sao/);
  assert.match(msgFallback, /LT7/);
  assert.equal(detectPolicyViolation(msgFallback).safe, true);

  const markRes = await markReviewResultOnSheet(
    sheetUrl,
    { orderId: '587331850590848297', rowNumber: 2, result: 'Đã nhắn khách' },
    mockFetch
  );
  assert.equal(markRes.ok, true);
  assert.equal(markRes.result, 'Đã nhắn khách');

  const parsedIds = parseManualOrderIds('#587331850590848297, 587214700939085645;\n587331850590848297  587511604766869080\nabc');
  assert.deepEqual(parsedIds, ['587331850590848297', '587214700939085645', '587511604766869080']);
});

test('AI-first routing sends compound after-sales queries to Gemini AI with decision-tree prompt', async () => {
  let capturedPrompt = '';
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'compound-1',
      customerName: 'Khách A',
      lastCustomerMessage: 'Đơn này của tôi bị lỗi, rách rồi. giờ tôi muốn đổi size hoặc bạn hỗ trợ tôi như nào, hoàn à?',
      messages: [
        {
          sender: 'customer',
          text: 'Đơn này của tôi bị lỗi, rách rồi. giờ tôi muốn đổi size hoặc bạn hỗ trợ tôi như nào, hoàn à?',
        },
      ],
      orderContext: 'Đơn #587663026205984566 | Phân loại: Màu Đen, S (50kg - 59kg) | Trạng thái: Đã giao',
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
    },
    generateAiReply: async ({ settings, conversation }) => {
      capturedPrompt = buildSystemInstruction(settings) + '\n' + buildConversationPrompt(conversation);
      return {
        shouldHandoff: false,
        handoffReason: '',
        confidence: 'high',
        reply: 'Dạ shop xin lỗi mình vì sản phẩm bị lỗi rách ạ! Mình gửi giúp shop ảnh/video chỗ lỗi để shop hỗ trợ đổi miễn phí 1-1 (có thể đổi sang size mình cần nếu còn hàng) mà không cần hoàn tiền trên app nhé ạ.',
      };
    },
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
  assert.equal(res.shouldStar, true);
  assert.match(capturedPrompt, /CÂY QUYẾT ĐỊNH NGHIỆP VỤ/);
  assert.match(capturedPrompt, /THÔNG TIN ĐƠN HÀNG HIỂN THỊ/);
});

test('White-label mode disables built-in size advisor & exchange flow and delegates to Gemini + .md docs', async () => {
  let capturedSystem = '';
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'wl-1',
      customerName: 'Khách Spa',
      lastCustomerMessage: 'Mình 39kg dùng liệu trình nào phù hợp ạ?',
      messages: [{ sender: 'customer', text: 'Mình 39kg dùng liệu trình nào phù hợp ạ?' }],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
      useBuiltinSizeAdvisor: false,
      useBuiltinExchangeFlow: false,
      shopName: 'Spa ABC',
      shopPrompt: 'Tư vấn liệu trình spa theo tài liệu.',
      shopFaq: 'Gói cơ bản 500k.',
    },
    generateAiReply: async ({ settings }) => {
      capturedSystem = buildSystemInstruction(settings);
      return {
        shouldHandoff: false,
        shouldStar: false,
        handoffReason: '',
        confidence: 'high',
        reply: 'Dạ Spa ABC gửi mình liệu trình phù hợp theo tài liệu của shop ạ!',
      };
    },
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
  assert.match(capturedSystem, /CHẾ ĐỘ ĐA NGÀNH THEO TÀI LIỆU SHOP/);
  assert.ok(!/85kg|20\.000đ/.test(capturedSystem));
});

test('Channel-specific tiktokPrompt and metaPrompt are injected into Gemini systemInstruction', () => {
  const tikPrompt = buildSystemInstruction({
    shopName: 'Dream Tears',
    channel: 'tiktok',
    shopPrompt: 'Chung',
    tiktokPrompt: 'Combo 2 bộ chọn 2 size thì note lại trong ghi chú đơn hàng.',
    metaPrompt: 'Meta only',
  });
  assert.match(tikPrompt, /note lại trong ghi chú đơn hàng/);
  assert.ok(!/Meta only/.test(tikPrompt));

  const metaPrompt = buildSystemInstruction({
    shopName: 'Dream Tears',
    channel: 'meta',
    shopPrompt: 'Chung',
    tiktokPrompt: 'TikTok only',
    metaPrompt: 'Freeship toàn quốc trên Fanpage.',
  });
  assert.match(metaPrompt, /Freeship toàn quốc trên Fanpage/);
  assert.ok(!/TikTok only/.test(metaPrompt));
});

test('yangyang_16601: Wrong-color complaint + photo + order ID does NOT ask for exchange size', async () => {
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'yangyang-16601',
      customerName: 'yangyang_16601',
      lastCustomerMessage: '587622592176424243',
      orderContext: 'Đơn #587622592176424243 | Phân loại: Màu Kem, XL (78kg - 85Kg) | Trạng thái: Đã giao hàng',
      messages: [
        { sender: 'customer', text: 'Sai màu shop ơi' },
        { sender: 'shop', text: 'dạ bạn cho mình xin ảnh ạ' },
        { sender: 'customer', text: '', hasMedia: true },
        { sender: 'shop', text: 'dạ mình đổi lại nha' },
        { sender: 'customer', text: '587622592176424243' },
      ],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
    },
    generateAiReply: async () => ({
      shouldHandoff: false,
      shouldStar: true,
      handoffReason: '',
      confidence: 'high',
      reply: 'Dạ shop đã nhận được ảnh và mã đơn #587622592176424243 (Màu Kem, XL) rồi ạ. Shop hỗ trợ đổi lại đúng Màu Kem miễn phí 1-1 cho mình nhé ạ!',
    }),
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
  assert.equal(res.shouldStar, true);
  assert.ok(!/đổi sang size gì/i.test(res.replyText));
});

test('Combo 2 sets with different sizes ("mua combo 2 bộ khác size nhau được không") routes to Gemini with tiktokPrompt', async () => {
  let capturedSystem = '';
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'combo-2size',
      customerName: 'Khách Combo',
      lastCustomerMessage: 'mua combo 2 bộ khác size nhau được không',
      messages: [{ sender: 'customer', text: 'mua combo 2 bộ khác size nhau được không' }],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
      tiktokPrompt: 'Đối với khách hàng muốn đặt 2 size đối với combo 2 bộ thì khách hàng có thể note lại trong ghi chú đơn hàng',
    },
    generateAiReply: async ({ settings }) => {
      capturedSystem = buildSystemInstruction(settings);
      return {
        shouldHandoff: false,
        shouldStar: false,
        handoffReason: '',
        confidence: 'high',
        reply: 'Dạ được ạ! Bạn đặt combo 2 bộ rồi note lại 2 size muốn lấy trong phần ghi chú đơn hàng giúp shop nhé ạ.',
      };
    },
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
  assert.match(capturedSystem, /note lại trong ghi chú đơn hàng/);
});

test('extractExchangeWithGemini extracts target size, color, orderId, and shop_fault from chat', async () => {
  const result = await extractExchangeWithGemini({
    apiKey: 'test-key',
    conversation: {
      customerName: 'Khách A',
      orderContext: 'Đơn #587622592176424243 | Màu Kem, S',
      messages: [
        { sender: 'customer', text: 'Đổi cho mình sang size M với màu Đen nhé, trên áo đang ghi size S rồi, áo bị rách tay' },
      ],
    },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    platformOrderId: '587622592176424243',
                    targetSize: 'M',
                    targetColor: 'Đen',
                    exchangeType: 'shop_fault',
                    note: 'Áo rách tay, đổi sang size M màu Đen',
                  }),
                },
              ],
            },
          },
        ],
      }),
    }),
  });

  assert.equal(result?.platformOrderId, '587622592176424243');
  assert.equal(result?.targetSize, 'M');
  assert.equal(result?.targetColor, 'Đen');
  assert.equal(result?.exchangeType, 'shop_fault');
  assert.match(result?.note || '', /size M/);
});

test('lookupOrderDeliveredDate stops exchange (>15 days since 25/11 delivery) even in Gemini AI-first mode', async () => {
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'delivered-over-15d',
      customerName: 'Khách Quá Hạn',
      lastCustomerMessage: 'Mình muốn đổi sang size L ạ',
      orderContext: 'Đơn #587256346754582524 | Ngày đặt: 24/11/2026 | Trạng thái: Đã giao hàng | Phân loại: Màu Đen, M',
      messages: [{ sender: 'customer', text: 'Mình muốn đổi sang size L ạ' }],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
      useBuiltinExchangeFlow: false,
    },
    lookupOrderDeliveredDate: async (orderId) => (orderId === '587256346754582524' ? '25/11/2026' : ''),
    generateAiReply: async () => {
      throw new Error('Should not call Gemini when order delivery is >15 days');
    },
  });

  assert.equal(res.action, 'handoff');
  assert.match(res.reason, /25\/11\/2026/);
  assert.match(res.reason, /quá hạn đổi trả 15 ngày/);
});

test('resolveExchangeWindowDays reads custom exchange window (e.g. 20 days) from .md prompt', async () => {
  const d = new Date(Date.now() - 18 * 86_400_000);
  const delivered18DaysAgo = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'delivered-within-20d',
      customerName: 'Khách 20 Ngày',
      lastCustomerMessage: 'Mình muốn đổi sang size L ạ',
      orderContext: `Đơn #587256346754582524 | Ngày đặt: ${delivered18DaysAgo} | Trạng thái: Đã giao hàng | Phân loại: Màu Đen, M`,
      messages: [{ sender: 'customer', text: 'Mình muốn đổi sang size L ạ' }],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'copilot',
      geminiApiKey: 'test-key',
      geminiFallback: true,
      useBuiltinExchangeFlow: false,
      tiktokPrompt: 'Đổi size theo nhu cầu: điều kiện trong 20 ngày từ ngày nhận.',
    },
    lookupOrderDeliveredDate: async () => delivered18DaysAgo,
    generateAiReply: async () => ({
      shouldHandoff: false,
      shouldStar: false,
      handoffReason: '',
      confidence: 'high',
      reply: 'Dạ đơn mình vẫn trong hạn 20 ngày, bạn gửi giúp shop ảnh tem mác nhé!',
    }),
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
});

test('pink_girl983: Media-only reply after shop asks for tag photo routes to Gemini Vision when built-in exchange flow is off', async () => {
  const res = await runConversationPipeline({
    payload: {
      channel: 'tiktok',
      conversationId: 'pink-girl-983',
      customerName: 'pink_girl983',
      lastCustomerMessage: '',
      hasMediaOnly: true,
      hasTrailingMedia: true,
      imageUrls: ['https://example.com/tag-photo.jpg'],
      orderContext: 'Đơn #587749154045395985 | Ngày đặt: 12/12/2026 | Trạng thái: Đã giao hàng | Phân loại: Màu Đen, L',
      messages: [
        { sender: 'customer', text: 'Mình muốn đổi sang size M' },
        { sender: 'shop', text: 'Mình vui lòng cho shop xin ảnh thể hiện rõ sản phẩm còn nguyên tem mác ạ' },
        { sender: 'customer', text: '', hasMedia: true },
      ],
    },
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'auto',
      geminiApiKey: 'test-key',
      geminiFallback: true,
      handoffOnMediaOnly: true,
      useBuiltinExchangeFlow: false,
    },
    generateAiReply: async () => ({
      shouldHandoff: false,
      shouldStar: true,
      handoffReason: '',
      confidence: 'high',
      reply: 'Dạ shop đã nhận được ảnh tem mác và hỗ trợ đổi sang size M thành công cho mình rồi ạ!',
    }),
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.source, 'gemini');
  assert.equal(res.shouldStar, true);
});

test('normalizeVnPhone strips (+84)0... and +84... cleanly to 10-digit 0... format', () => {
  assert.equal(normalizeVnPhone('(+84)0971829021'), '0971829021');
  assert.equal(normalizeVnPhone('(+84)971829021'), '0971829021');
  assert.equal(normalizeVnPhone('+84 971 829 021'), '0971829021');
  assert.equal(normalizeVnPhone('0971829021'), '0971829021');
});

test('vtrg_03: pickMatchingOrderItemSpec selects the white shirt from a 2-item order when customer says "đổi áo trắng"', () => {
  const detail = {
    itemSpec: 'LT1 - ĐEN - L',
    items: [
      { spec: 'LT1 - ĐEN - L', name: 'Áo Thun Dài Tay Dream Tears', sku: 'LT1 - ĐEN - L', variant: 'Màu Đen, L' },
      { spec: 'LT4 - TRẮNG - L', name: 'Áo Thun Dài Tay BEYOND Dream Tears', sku: 'LT4 - TRẮNG - L', variant: 'Màu Trắng, L' },
    ],
  };
  const chosen = pickMatchingOrderItemSpec(detail, 'áo trắng Mình muốn đổi áo trắng xuống sz M ạ');
  assert.equal(chosen, 'LT4 - TRẮNG - L');

  const bothAll = pickMatchingOrderItemSpecs(detail, 'Mình muốn đổi cả 2 áo xuống sz M ạ');
  assert.deepEqual(bothAll, ['LT1 - ĐEN - L', 'LT4 - TRẮNG - L']);

  const bothNamed = pickMatchingOrderItemSpecs(detail, 'Đổi áo đen và áo trắng xuống sz M');
  assert.deepEqual(bothNamed, ['LT1 - ĐEN - L', 'LT4 - TRẮNG - L']);
});

test('parseGeminiApiKeys and postWithModelFallback rotate and failover on 429 quota error', async () => {
  assert.deepEqual(parseGeminiApiKeys('key-1\nkey-2, key-3; key-1'), ['key-1', 'key-2', 'key-3']);

  const seenKeys = [];
  const res = await testGeminiConnection(
    'key-1\nkey-2',
    'gemini-3.8-flash',
    async (url, opts) => {
      if (String(url).includes('/models?')) {
        return { ok: true, status: 200, json: async () => ({ models: [] }) };
      }
      const key = opts?.headers?.['x-goog-api-key'];
      seenKeys.push(key);
      if (key === 'key-1') {
        return { ok: false, status: 429, text: async () => 'RESOURCE_EXHAUSTED' };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
      };
    },
    async () => {}
  );

  assert.equal(res.ok, true);
  assert.ok(seenKeys.includes('key-1'));
  assert.ok(seenKeys.includes('key-2'));
});

test('applyExchangeColorAndSize replaces color & size inline in SKU notation', () => {
  assert.equal(
    applyExchangeColorAndSize('NW3 - XANH THAN ĐẬM - S', 'Đen', ''),
    'NW3 - ĐEN - S'
  );
  assert.equal(
    applyExchangeColorAndSize('NW3 - XANH THAN ĐẬM - M', 'Đen', 'L'),
    'NW3 - ĐEN - L'
  );
  assert.equal(
    applyExchangeColorAndSize('AP55 - TRẮNG - XL', '', 'm'),
    'AP55 - TRẮNG - M'
  );
});
