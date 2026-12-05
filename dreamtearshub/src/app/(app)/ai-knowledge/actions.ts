"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getAiConfig, saveAiConfigPartial, type AiChannel, type AiKbDoc, type AiRule, type OrderFormatRules } from "@/lib/ai-config";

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
