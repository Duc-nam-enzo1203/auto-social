"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getAiConfig, saveAiConfigPartial, type AiChannel, type AiConfig, type AiKbDoc, type AiRule, type OrderFormatRules } from "@/lib/ai-config";

export async function saveOrderFormatRulesAction(rules: OrderFormatRules) {
  await requireAdmin();
  await saveAiConfigPartial({
    orderFormatRules: {
      normalExchangePrefix: String(rules.normalExchangePrefix || "DT20").trim(),
      normalExchangeStatus: String(rules.normalExchangeStatus ?? "").trim(),
      normalExchangeCod: Math.max(0, Number(rules.normalExchangeCod) || 0),
      faultExchangePrefix: String(rules.faultExchangePrefix || "DT").trim(),
      faultExchangeStatus: String(rules.faultExchangeStatus ?? "").trim(),
      faultExchangeCod: Math.max(0, Number(rules.faultExchangeCod) || 0),
      newExternalStatus: String(rules.newExternalStatus ?? "").trim(),
    },
  });
  revalidatePath("/ai-knowledge");
  return { ok: true };
}

export async function saveShopContextAction(
  shopContext: string,
  tiktokContext: string,
  metaContext: string,
  handoffRaw: string,
) {
  await requireAdmin();
  const handoffKeywords = handoffRaw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  await saveAiConfigPartial({
    shopContext: shopContext.trim(),
    tiktokContext: tiktokContext.trim(),
    metaContext: metaContext.trim(),
    handoffKeywords,
  });
  revalidatePath("/ai-knowledge");
  return { ok: true };
}

export async function saveRuleAction(rule: Omit<AiRule, "id"> & { id?: string }) {
  await requireAdmin();
  const cfg = await getAiConfig();
  const id = rule.id || `rule-${Date.now()}`;
  const cleanRule: AiRule = {
    id,
    name: rule.name.trim() || "Rule mới",
    channel: (["all", "tiktok", "meta"].includes(String(rule.channel)) ? rule.channel : "all") as AiChannel,
    keywords: rule.keywords.map((k) => k.trim()).filter(Boolean),
    matchType: rule.matchType || "contains",
    response: rule.response.trim(),
    priority: Number(rule.priority) || 50,
    enabled: rule.enabled !== false,
  };
  const idx = cfg.rules.findIndex((r) => r.id === id);
  const nextRules = idx >= 0 ? cfg.rules.map((r) => (r.id === id ? cleanRule : r)) : [cleanRule, ...cfg.rules];
  await saveAiConfigPartial({ rules: nextRules });
  revalidatePath("/ai-knowledge");
  return { ok: true, rule: cleanRule };
}

export async function toggleRuleAction(id: string, enabled: boolean) {
  await requireAdmin();
  const cfg = await getAiConfig();
  const nextRules = cfg.rules.map((r) => (r.id === id ? { ...r, enabled } : r));
  await saveAiConfigPartial({ rules: nextRules });
  revalidatePath("/ai-knowledge");
  return { ok: true };
}

export async function deleteRuleAction(id: string) {
  await requireAdmin();
  const cfg = await getAiConfig();
  await saveAiConfigPartial({ rules: cfg.rules.filter((r) => r.id !== id) });
  revalidatePath("/ai-knowledge");
  return { ok: true };
}

export async function saveKbDocAction(doc: { id?: string; name: string; channel?: AiChannel; content: string }) {
  await requireAdmin();
  const cfg = await getAiConfig();
  const id = doc.id || `doc-${Date.now()}`;
  const cleanDoc: AiKbDoc = {
    id,
    name: doc.name.trim() || "Tài liệu mới",
    channel: (["all", "tiktok", "meta"].includes(String(doc.channel)) ? doc.channel : "all") as AiChannel,
    content: doc.content.trim(),
    updatedAt: new Date().toISOString(),
  };
  const idx = cfg.kbDocs.findIndex((d) => d.id === id);
  const nextDocs = idx >= 0 ? cfg.kbDocs.map((d) => (d.id === id ? cleanDoc : d)) : [cleanDoc, ...cfg.kbDocs];
  await saveAiConfigPartial({ kbDocs: nextDocs });
  revalidatePath("/ai-knowledge");
  return { ok: true, doc: cleanDoc };
}

export async function deleteKbDocAction(id: string) {
  await requireAdmin();
  const cfg = await getAiConfig();
  await saveAiConfigPartial({ kbDocs: cfg.kbDocs.filter((d) => d.id !== id) });
  revalidatePath("/ai-knowledge");
  return { ok: true };
}

export async function saveFullAiConfigAction(payload: Partial<AiConfig>) {
  await requireAdmin();
  const nextPartial: Partial<AiConfig> = {};

  if (typeof payload.shopContext === "string") nextPartial.shopContext = payload.shopContext.trim();
  if (typeof payload.tiktokContext === "string") nextPartial.tiktokContext = payload.tiktokContext.trim();
  if (typeof payload.metaContext === "string") nextPartial.metaContext = payload.metaContext.trim();

  if (Array.isArray(payload.handoffKeywords)) {
    nextPartial.handoffKeywords = payload.handoffKeywords
      .map((s) => String(s).trim())
      .filter(Boolean);
  }

  if (Array.isArray(payload.rules)) {
    nextPartial.rules = payload.rules.map((r, idx) => ({
      id: String(r.id || `rule-${Date.now()}-${idx}`).trim(),
      name: String(r.name || "Rule mới").trim(),
      channel: (["all", "tiktok", "meta"].includes(String(r.channel)) ? r.channel : "all") as AiChannel,
      keywords: Array.isArray(r.keywords) ? r.keywords.map((k) => String(k).trim()).filter(Boolean) : [],
      matchType: (["contains", "exact", "regex"].includes(String(r.matchType)) ? r.matchType : "contains") as "contains" | "exact" | "regex",
      response: String(r.response || "").trim(),
      priority: Number(r.priority) || 50,
      enabled: r.enabled !== false,
    }));
  }

  if (Array.isArray(payload.kbDocs)) {
    nextPartial.kbDocs = payload.kbDocs.map((d, idx) => ({
      id: String(d.id || `doc-${Date.now()}-${idx}`).trim(),
      name: String(d.name || "Tài liệu mới").trim(),
      channel: (["all", "tiktok", "meta"].includes(String(d.channel)) ? d.channel : "all") as AiChannel,
      content: String(d.content || "").trim(),
      updatedAt: typeof d.updatedAt === "string" && d.updatedAt ? d.updatedAt : new Date().toISOString(),
    }));
  }

  if (payload.orderFormatRules && typeof payload.orderFormatRules === "object") {
    const o = payload.orderFormatRules;
    nextPartial.orderFormatRules = {
      normalExchangePrefix: String(o.normalExchangePrefix || "DT20").trim(),
      normalExchangeStatus: String(o.normalExchangeStatus ?? "").trim(),
      normalExchangeCod: Math.max(0, Number(o.normalExchangeCod) || 0),
      faultExchangePrefix: String(o.faultExchangePrefix || "DT").trim(),
      faultExchangeStatus: String(o.faultExchangeStatus ?? "").trim(),
      faultExchangeCod: Math.max(0, Number(o.faultExchangeCod) || 0),
      newExternalStatus: String(o.newExternalStatus ?? "").trim(),
    };
  }

  await saveAiConfigPartial(nextPartial);
  revalidatePath("/ai-knowledge");
  return { ok: true };
}
