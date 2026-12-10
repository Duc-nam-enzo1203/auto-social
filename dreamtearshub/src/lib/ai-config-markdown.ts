import type { AiChannel, AiConfig, AiKbDoc, AiRule, OrderFormatRules } from "@/lib/ai-config";

function normalizeChannel(raw: string | undefined): AiChannel {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "tiktok" || v === "chỉ tiktok") return "tiktok";
  if (v === "meta" || v === "fanpage" || v === "chỉ fanpage (meta)") return "meta";
  return "all";
}

function normalizeMatchType(raw: string | undefined): "contains" | "exact" | "regex" {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "exact") return "exact";
  if (v === "regex") return "regex";
  return "contains";
}

export function aiConfigToMarkdown(cfg: AiConfig): string {
  const lines: string[] = [
    "<!-- AutoSocial AI Config (.md) — Bạn có thể sửa trực tiếp nội dung bên dưới rồi bấm Lưu -->",
    "",
    "# 1. Ngữ cảnh dùng chung",
    cfg.shopContext.trim(),
    "",
    "# 2. Ngữ cảnh TikTok Shop",
    cfg.tiktokContext.trim(),
    "",
    "# 3. Ngữ cảnh Fanpage (Meta)",
    cfg.metaContext.trim(),
    "",
    "# 4. Từ khóa chuyển nhân viên (Handoff)",
    cfg.handoffKeywords.join(", "),
    "",
    "# 5. Rules từ khóa",
  ];

  for (const rule of cfg.rules) {
    const statusTag = rule.enabled !== false ? "BẬT" : "TẮT";
    lines.push(
      "",
      `## [${statusTag}] ${rule.name}`,
      `- id: ${rule.id}`,
      `- kênh: ${rule.channel || "all"}`,
      `- kiểu: ${rule.matchType || "contains"}`,
      `- ưu tiên: ${rule.priority ?? 50}`,
      `- từ khóa: ${(rule.keywords || []).join(", ")}`,
      "Trả lời:",
      (rule.response || "").trim(),
    );
  }

  lines.push("", "# 6. Tài liệu Offline (KB)");
  for (const doc of cfg.kbDocs) {
    lines.push(
      "",
      `## ${doc.name}`,
      `- id: ${doc.id}`,
      `- kênh: ${doc.channel || "all"}`,
      "",
      (doc.content || "").trim(),
    );
  }

  const o = cfg.orderFormatRules;
  lines.push(
    "",
    "# 7. Định dạng Đơn đổi & Đơn ngoài",
    `- Đổi thường - Tiền tố: ${o.normalExchangePrefix}`,
    `- Đổi thường - COD: ${o.normalExchangeCod}`,
    `- Đổi thường - Trạng thái Sheet: ${o.normalExchangeStatus}`,
    `- Đổi lỗi shop - Tiền tố: ${o.faultExchangePrefix}`,
    `- Đổi lỗi shop - COD: ${o.faultExchangeCod}`,
    `- Đổi lỗi shop - Trạng thái Sheet: ${o.faultExchangeStatus}`,
    `- Đơn ngoài mới - Trạng thái Sheet: ${o.newExternalStatus}`,
    "",
  );

  return lines.join("\n");
}

function splitTopSections(md: string): Map<number, string> {
  const sections = new Map<number, string>();
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let currentNum: number | null = null;
  let buf: string[] = [];

  for (const line of lines) {
    const topMatch = line.match(/^#\s+([1-7])\.\s+/);
    if (topMatch) {
      if (currentNum !== null) {
        sections.set(currentNum, buf.join("\n").trim());
      }
      currentNum = Number(topMatch[1]);
      buf = [];
      continue;
    }
    if (currentNum !== null) {
      buf.push(line);
    }
  }
  if (currentNum !== null) {
    sections.set(currentNum, buf.join("\n").trim());
  }
  return sections;
}

function parseRulesSection(body: string): AiRule[] {
  if (!body.trim()) return [];
  const blocks = body.split(/^##\s+/m).map((b) => b.trim()).filter(Boolean);
  const rules: AiRule[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const blockLines = blocks[i].split("\n");
    const header = blockLines[0].trim();
    let enabled = true;
    let name = header;
    const tagMatch = header.match(/^\[(BẬT|TẮT)\]\s*(.+)$/i);
    if (tagMatch) {
      enabled = tagMatch[1].toUpperCase() === "BẬT";
      name = tagMatch[2].trim();
    }

    let id = `rule-${Date.now()}-${i}`;
    let channel: AiChannel = "all";
    let matchType: "contains" | "exact" | "regex" = "contains";
    let priority = 50;
    let keywords: string[] = [];
    const responseLines: string[] = [];
    let inResponse = false;

    for (let j = 1; j < blockLines.length; j++) {
      const l = blockLines[j];
      if (!inResponse) {
        if (/^Trả lời\s*:/i.test(l.trim())) {
          inResponse = true;
          const inline = l.trim().replace(/^Trả lời\s*:\s*/i, "");
          if (inline) responseLines.push(inline);
          continue;
        }
        const meta = l.match(/^-\s*([^:]+):\s*(.*)$/);
        if (meta) {
          const key = meta[1].trim().toLowerCase();
          const val = meta[2].trim();
          if (key === "id" && val) id = val;
          else if (key === "kênh" || key === "channel") channel = normalizeChannel(val);
          else if (key === "kiểu" || key === "matchtype") matchType = normalizeMatchType(val);
          else if (key === "ưu tiên" || key === "priority") priority = Number(val) || 50;
          else if (key === "từ khóa" || key === "keywords") {
            keywords = val.split(/[,;\n]/).map((k) => k.trim()).filter(Boolean);
          }
          continue;
        }
      } else {
        responseLines.push(l);
      }
    }

    rules.push({
      id,
      name: name || "Rule mới",
      channel,
      keywords,
      matchType,
      response: responseLines.join("\n").trim(),
      priority,
      enabled,
    });
  }

  return rules;
}

function parseKbSection(body: string): AiKbDoc[] {
  if (!body.trim()) return [];
  const blocks = body.split(/^##\s+/m).map((b) => b.trim()).filter(Boolean);
  const docs: AiKbDoc[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const blockLines = blocks[i].split("\n");
    const name = blockLines[0].trim() || `Tài liệu ${i + 1}`;
    let id = `doc-${Date.now()}-${i}`;
    let channel: AiChannel = "all";
    const contentLines: string[] = [];
    let readingMeta = true;

    for (let j = 1; j < blockLines.length; j++) {
      const l = blockLines[j];
      if (readingMeta) {
        const meta = l.match(/^-\s*([^:]+):\s*(.*)$/);
        if (meta) {
          const key = meta[1].trim().toLowerCase();
          const val = meta[2].trim();
          if (key === "id" && val) {
            id = val;
            continue;
          }
          if (key === "kênh" || key === "channel") {
            channel = normalizeChannel(val);
            continue;
          }
        }
        if (!l.trim() && contentLines.length === 0) continue;
        readingMeta = false;
      }
      contentLines.push(l);
    }

    docs.push({
      id,
      name,
      channel,
      content: contentLines.join("\n").trim(),
      updatedAt: new Date().toISOString(),
    });
  }

  return docs;
}

function parseOrderRulesSection(body: string, fallback: OrderFormatRules): OrderFormatRules {
  const next: OrderFormatRules = { ...fallback };
  for (const line of body.split("\n")) {
    const m = line.match(/^-\s*([^:]+):\s*(.*)$/);
    if (!m) continue;
    const k = m[1].trim().toLowerCase();
    const v = m[2].trim();
    if (k === "đổi thường - tiền tố") next.normalExchangePrefix = v || "DT20";
    else if (k === "đổi thường - cod") next.normalExchangeCod = Math.max(0, Number(v) || 0);
    else if (k === "đổi thường - trạng thái sheet") next.normalExchangeStatus = v;
    else if (k === "đổi lỗi shop - tiền tố") next.faultExchangePrefix = v || "DT";
    else if (k === "đổi lỗi shop - cod") next.faultExchangeCod = Math.max(0, Number(v) || 0);
    else if (k === "đổi lỗi shop - trạng thái sheet") next.faultExchangeStatus = v;
    else if (k === "đơn ngoài mới - trạng thái sheet") next.newExternalStatus = v;
  }
  return next;
}

export function markdownToAiConfig(md: string, fallbackOrderRules: OrderFormatRules): Partial<AiConfig> {
  const trimmed = String(md || "").trim();
  if (!trimmed) {
    throw new Error("Nội dung file .md đang trống.");
  }

  // Fallback if user pasted/uploaded a JSON file
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Partial<AiConfig>;
  }

  const sections = splitTopSections(trimmed);
  if (sections.size === 0) {
    throw new Error("Không tìm thấy các mục `# 1.`, `# 2.`, ... trong file Markdown.");
  }

  const out: Partial<AiConfig> = {};
  if (sections.has(1)) out.shopContext = sections.get(1) || "";
  if (sections.has(2)) out.tiktokContext = sections.get(2) || "";
  if (sections.has(3)) out.metaContext = sections.get(3) || "";
  if (sections.has(4)) {
    out.handoffKeywords = (sections.get(4) || "")
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (sections.has(5)) out.rules = parseRulesSection(sections.get(5) || "");
  if (sections.has(6)) out.kbDocs = parseKbSection(sections.get(6) || "");
  if (sections.has(7)) out.orderFormatRules = parseOrderRulesSection(sections.get(7) || "", fallbackOrderRules);

  return out;
}
