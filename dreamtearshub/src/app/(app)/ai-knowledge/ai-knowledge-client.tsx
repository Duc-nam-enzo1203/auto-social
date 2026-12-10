"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import type { AiChannel, AiConfig, AiRule, OrderFormatRules } from "@/lib/ai-config";
import { aiConfigToMarkdown, markdownToAiConfig } from "@/lib/ai-config-markdown";
import { Badge, Field, SectionTitle, buttonClass } from "@/components/ui";
import {
  deleteKbDocAction,
  deleteRuleAction,
  saveFullAiConfigAction,
  saveKbDocAction,
  saveOrderFormatRulesAction,
  saveRuleAction,
  saveShopContextAction,
  toggleRuleAction,
} from "./actions";

function channelLabel(ch?: AiChannel) {
  if (ch === "tiktok") return "Chỉ TikTok";
  if (ch === "meta") return "Chỉ Fanpage (Meta)";
  return "Dùng chung";
}

export function AiKnowledgeClient({ initialConfig }: { initialConfig: AiConfig }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shopContext, setShopContext] = useState(initialConfig.shopContext);
  const [tiktokContext, setTiktokContext] = useState(initialConfig.tiktokContext);
  const [metaContext, setMetaContext] = useState(initialConfig.metaContext);
  const [handoffText, setHandoffText] = useState(initialConfig.handoffKeywords.join(", "));
  const [contextMsg, setContextMsg] = useState("");

  // New / Edit Rule state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState("");
  const [ruleChannel, setRuleChannel] = useState<AiChannel>("all");
  const [ruleKeywords, setRuleKeywords] = useState("");
  const [ruleMatchType, setRuleMatchType] = useState<"contains" | "exact" | "regex">("contains");
  const [rulePriority, setRulePriority] = useState("80");
  const [ruleResponse, setRuleResponse] = useState("");
  const [ruleMsg, setRuleMsg] = useState("");

  // New / Edit KB Doc state
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [docName, setDocName] = useState("");
  const [docChannel, setDocChannel] = useState<AiChannel>("all");
  const [docContent, setDocContent] = useState("");
  const [docMsg, setDocMsg] = useState("");

  // Order Format Rules state
  const [orderRules, setOrderRules] = useState<OrderFormatRules>(initialConfig.orderFormatRules);
  const [orderRulesMsg, setOrderRulesMsg] = useState("");

  // Unified 1-file (.md) editor state
  const [editorMode, setEditorMode] = useState<"sections" | "single_file">("sections");
  const buildUnifiedPayload = (cfg: {
    shopContext: string;
    tiktokContext: string;
    metaContext: string;
    handoffKeywords: string[];
    rules: AiConfig["rules"];
    kbDocs: AiConfig["kbDocs"];
    orderFormatRules: OrderFormatRules;
  }) => aiConfigToMarkdown(cfg);

  const [singleFileText, setSingleFileText] = useState(() =>
    buildUnifiedPayload({
      shopContext: initialConfig.shopContext,
      tiktokContext: initialConfig.tiktokContext,
      metaContext: initialConfig.metaContext,
      handoffKeywords: initialConfig.handoffKeywords,
      rules: initialConfig.rules,
      kbDocs: initialConfig.kbDocs,
      orderFormatRules: initialConfig.orderFormatRules,
    }),
  );
  const [singleFileError, setSingleFileError] = useState("");
  const [singleFileMsg, setSingleFileMsg] = useState("");

  function syncSingleFileFromState() {
    const handoffKeywords = handoffText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    setSingleFileText(
      buildUnifiedPayload({
        shopContext,
        tiktokContext,
        metaContext,
        handoffKeywords,
        rules: initialConfig.rules,
        kbDocs: initialConfig.kbDocs,
        orderFormatRules: orderRules,
      }),
    );
    setSingleFileError("");
    setSingleFileMsg("Đã đồng bộ nội dung mới nhất sang file .md.");
  }

  function downloadSingleFile() {
    const blob = new Blob([singleFileText], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `autosocial-ai-config-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleUploadSingleFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      setSingleFileText(content);
      setSingleFileError("");
      setSingleFileMsg(`Đã nạp file "${file.name}". Bấm "Lưu toàn bộ từ 1 File" để áp dụng.`);
    };
    reader.readAsText(file, "utf-8");
  }

  function handleSaveSingleFile() {
    setSingleFileError("");
    setSingleFileMsg("");
    let parsed: Partial<AiConfig>;
    try {
      parsed = markdownToAiConfig(singleFileText, orderRules);
    } catch (err) {
      setSingleFileError(`Lỗi đọc file .md: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setSingleFileError("Nội dung file không hợp lệ.");
      return;
    }
    startTransition(async () => {
      await saveFullAiConfigAction(parsed);
      if (typeof parsed.shopContext === "string") setShopContext(parsed.shopContext);
      if (typeof parsed.tiktokContext === "string") setTiktokContext(parsed.tiktokContext);
      if (typeof parsed.metaContext === "string") setMetaContext(parsed.metaContext);
      if (Array.isArray(parsed.handoffKeywords)) setHandoffText(parsed.handoffKeywords.join(", "));
      if (parsed.orderFormatRules && typeof parsed.orderFormatRules === "object") {
        setOrderRules(parsed.orderFormatRules);
      }
      setSingleFileMsg("Đã lưu toàn bộ Tài liệu, Prompt, Rules & Định dạng đơn từ file .md!");
      router.refresh();
    });
  }

  function loadRuleToForm(rule: AiRule) {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleChannel(rule.channel || "all");
    setRuleKeywords(rule.keywords.join(", "));
    setRuleMatchType(rule.matchType);
    setRulePriority(String(rule.priority));
    setRuleResponse(rule.response);
  }

  function resetRuleForm() {
    setEditingRuleId(null);
    setRuleName("");
    setRuleChannel("all");
    setRuleKeywords("");
    setRuleMatchType("contains");
    setRulePriority("80");
    setRuleResponse("");
  }

  return (
    <div className="grid max-w-[1280px] gap-10">
      {/* Mode switcher: Giao diện từng mục vs Chỉnh sửa tập trung 1 File */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
        <div className="flex flex-col gap-1">
          <strong className="text-sm">Chế độ chỉnh sửa Tài liệu &amp; Rules AI</strong>
          <span className="text-xs text-muted">
            Chuyển sang chế độ <strong>1 File tập trung</strong> để xem, tải xuống, nạp file hoặc sửa toàn bộ Prompt, Handoff, Rules từ khóa, KB Docs &amp; Định dạng đơn trong cùng 1 nơi.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={buttonClass(editorMode === "sections" ? "primary" : "ghost")}
            onClick={() => setEditorMode("sections")}
          >
            Giao diện từng mục
          </button>
          <button
            type="button"
            className={buttonClass(editorMode === "single_file" ? "primary" : "ghost")}
            onClick={() => {
              syncSingleFileFromState();
              setEditorMode("single_file");
            }}
          >
            <FileText className="h-4 w-4" />
            Chỉnh sửa 1 File
          </button>
        </div>
      </div>

      {editorMode === "single_file" ? (
        <section className="grid gap-4 rounded-xl border border-hairline-soft bg-canvas-soft p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <SectionTitle title="Trình chỉnh sửa tập trung (1 File .md)." />
              <p className="text-xs text-muted">
                Viết trực tiếp bằng Markdown dễ đọc: <code># 1. Ngữ cảnh dùng chung</code> → <code># 5. Rules từ khóa</code> → <code># 6. Tài liệu Offline (KB)</code> → <code># 7. Định dạng Đơn đổi &amp; Đơn ngoài</code>. (Vẫn hỗ trợ nạp lại file <code>.json</code> nếu cần.)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={buttonClass("ghost")} onClick={syncSingleFileFromState}>
                <RefreshCw className="h-4 w-4" />
                Đồng bộ lại
              </button>
              <button type="button" className={buttonClass("ghost")} onClick={downloadSingleFile}>
                <Download className="h-4 w-4" />
                Tải 1 File (.md)
              </button>
              <label className={`${buttonClass("ghost")} cursor-pointer`}>
                <Upload className="h-4 w-4" />
                Nạp File (.md)
                <input
                  type="file"
                  accept=".md,.txt,.json,text/markdown,application/json"
                  className="hidden"
                  onChange={(e) => {
                    handleUploadSingleFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <textarea
            rows={28}
            spellCheck={false}
            value={singleFileText}
            onChange={(e) => {
              setSingleFileText(e.target.value);
              setSingleFileError("");
            }}
            className="field font-mono text-xs leading-relaxed"
          />

          {singleFileError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {singleFileError}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pending}
              className={buttonClass("primary")}
              onClick={handleSaveSingleFile}
            >
              Lưu toàn bộ từ 1 File
            </button>
            {singleFileMsg ? <span className="text-xs text-muted">{singleFileMsg}</span> : null}
          </div>
        </section>
      ) : null}

      {/* 1. Shop Context & Handoff */}
      <section className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
        <div>
          <SectionTitle title="Ngữ cảnh & Handoff." />
          <p className="text-sm text-muted">
            Prompt nền tảng cho Gemini AI (xưng hô, giọng điệu, quy tắc chung) và các từ khóa tự động chuyển nhân viên thật.
          </p>
        </div>
        <div className="flex flex-col gap-4">
          <Field label="Ngữ cảnh dùng chung (All kênh)">
            <textarea
              rows={6}
              value={shopContext}
              onChange={(e) => setShopContext(e.target.value)}
              className="field"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bổ sung riêng cho TikTok Shop">
              <textarea
                rows={4}
                value={tiktokContext}
                onChange={(e) => setTiktokContext(e.target.value)}
                className="field"
              />
            </Field>
            <Field label="Bổ sung riêng cho Fanpage (Meta)">
              <textarea
                rows={4}
                value={metaContext}
                onChange={(e) => setMetaContext(e.target.value)}
                className="field"
              />
            </Field>
          </div>
          <Field label="Từ khóa chuyển nhân viên (Handoff)" hint="Ngăn cách bằng dấu phẩy hoặc xuống dòng">
            <textarea
              rows={2}
              value={handoffText}
              onChange={(e) => setHandoffText(e.target.value)}
              className="field"
            />
          </Field>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={pending}
              className={buttonClass("primary")}
              onClick={() => {
                setContextMsg("");
                startTransition(async () => {
                  await saveShopContextAction(shopContext, tiktokContext, metaContext, handoffText);
                  setContextMsg("Đã lưu ngữ cảnh & từ khóa Handoff.");
                  router.refresh();
                });
              }}
            >
              Lưu ngữ cảnh
            </button>
            {contextMsg ? <span className="text-xs text-muted">{contextMsg}</span> : null}
          </div>
        </div>
      </section>

      {/* 2. Keyword Rules */}
      <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
        <div>
          <SectionTitle title="Rules từ khóa." />
          <p className="text-sm text-muted">
            Ưu tiên khớp trước khi gọi AI. Độ ưu tiên càng cao càng được kiểm tra trước.
          </p>
        </div>
        <div className="flex flex-col gap-6">
          <div className="grid gap-3 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Tên rule" className="sm:col-span-2">
                <input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="VD: Khách hỏi ship tỉnh"
                  className="field"
                />
              </Field>
              <Field label="Phạm vi kênh">
                <select
                  value={ruleChannel}
                  onChange={(e) => setRuleChannel(e.target.value as AiChannel)}
                  className="field"
                >
                  <option value="all">Dùng chung (All)</option>
                  <option value="tiktok">Chỉ TikTok</option>
                  <option value="meta">Chỉ Fanpage (Meta)</option>
                </select>
              </Field>
              <Field label="Độ ưu tiên">
                <input
                  type="number"
                  value={rulePriority}
                  onChange={(e) => setRulePriority(e.target.value)}
                  className="field num"
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Từ khóa (ngăn cách dấu phẩy)" className="sm:col-span-2">
                <input
                  value={ruleKeywords}
                  onChange={(e) => setRuleKeywords(e.target.value)}
                  placeholder="ship tỉnh, phí ship, bao nhiêu tiền ship"
                  className="field"
                />
              </Field>
              <Field label="Kiểu khớp">
                <select
                  value={ruleMatchType}
                  onChange={(e) => setRuleMatchType(e.target.value as "contains" | "exact" | "regex")}
                  className="field"
                >
                  <option value="contains">Chứa từ khóa</option>
                  <option value="exact">Khớp chính xác</option>
                  <option value="regex">Regex</option>
                </select>
              </Field>
            </div>
            <Field label="Nội dung trả lời">
              <textarea
                rows={3}
                value={ruleResponse}
                onChange={(e) => setRuleResponse(e.target.value)}
                placeholder="Dạ shop giao toàn quốc..."
                className="field"
              />
            </Field>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pending || !ruleKeywords.trim() || !ruleResponse.trim()}
                className={buttonClass("primary", "sm")}
                onClick={() => {
                  setRuleMsg("");
                  startTransition(async () => {
                    await saveRuleAction({
                      id: editingRuleId || undefined,
                      name: ruleName || "Rule mới",
                      channel: ruleChannel,
                      keywords: ruleKeywords.split(","),
                      matchType: ruleMatchType,
                      priority: Number(rulePriority) || 50,
                      response: ruleResponse,
                      enabled: true,
                    });
                    resetRuleForm();
                    setRuleMsg("Đã lưu rule.");
                    router.refresh();
                  });
                }}
              >
                <Plus />
                {editingRuleId ? "Cập nhật rule" : "Thêm rule"}
              </button>
              {editingRuleId ? (
                <button type="button" className={buttonClass("outline", "sm")} onClick={resetRuleForm}>
                  Hủy sửa
                </button>
              ) : null}
              {ruleMsg ? <span className="text-xs text-muted">{ruleMsg}</span> : null}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {(
              [
                { key: "all", title: "Dùng chung (All kênh)" },
                { key: "tiktok", title: "Chỉ TikTok Shop" },
                { key: "meta", title: "Chỉ Fanpage (Meta)" },
              ] as const
            ).map((col) => {
              const colRules = initialConfig.rules
                .filter((r) => (r.channel || "all") === col.key)
                .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
              return (
                <div key={col.key} className="flex flex-col gap-3 rounded-xl border border-hairline-soft bg-canvas-soft/50 p-3">
                  <div className="flex items-center justify-between gap-2 border-b border-hairline-soft pb-2">
                    <div className="flex items-center gap-2">
                      <strong className="text-sm">{col.title}</strong>
                      <Badge>{colRules.length}</Badge>
                    </div>
                    <button
                      type="button"
                      className={buttonClass("outline", "sm")}
                      onClick={() => {
                        resetRuleForm();
                        setRuleChannel(col.key);
                      }}
                    >
                      <Plus />
                      Thêm
                    </button>
                  </div>

                  {colRules.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted">Chưa có rule nào.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {colRules.map((r) => (
                        <div key={r.id} className="flex flex-col gap-2 rounded-lg border border-hairline-soft bg-canvas p-3">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <strong className="text-xs font-semibold">{r.name}</strong>
                            <div className="flex items-center gap-1">
                              <Badge>{`P${r.priority}`}</Badge>
                              <Badge tone={r.enabled ? "success" : undefined}>{r.enabled ? "Bật" : "Tắt"}</Badge>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted">
                            <span className="font-medium">Từ khóa:</span> {r.keywords.join(", ")}
                          </p>
                          <p className="line-clamp-3 text-xs">{r.response}</p>
                          <div className="flex items-center justify-end gap-1 pt-1">
                            <button
                              type="button"
                              className={buttonClass("outline", "sm")}
                              onClick={() =>
                                startTransition(async () => {
                                  await toggleRuleAction(r.id, !r.enabled);
                                  router.refresh();
                                })
                              }
                            >
                              {r.enabled ? "Tắt" : "Bật"}
                            </button>
                            <button type="button" className={buttonClass("outline", "sm")} onClick={() => loadRuleToForm(r)}>
                              Sửa
                            </button>
                            <button
                              type="button"
                              className={buttonClass("ghost", "sm")}
                              aria-label="Xóa rule"
                              onClick={() =>
                                startTransition(async () => {
                                  await deleteRuleAction(r.id);
                                  router.refresh();
                                })
                              }
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Knowledge Base Documents */}
      <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
        <div>
          <SectionTitle title="Tài liệu Offline (KB)." />
          <p className="text-sm text-muted">
            Dán nội dung Q&amp;A (<code>Q: ... / A: ...</code>) hoặc tải lên file <code>.txt</code>, <code>.md</code>, <code>.csv</code>, <code>.json</code>.
          </p>
        </div>
        <div className="flex flex-col gap-6">
          <div className="grid gap-3 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <Field label="Tên tài liệu" className="min-w-[200px] flex-1">
                <input
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  placeholder="VD: Chính sách bảo hành & đổi trả"
                  className="field"
                />
              </Field>
              <Field label="Phạm vi kênh" className="w-[170px]">
                <select
                  value={docChannel}
                  onChange={(e) => setDocChannel(e.target.value as AiChannel)}
                  className="field"
                >
                  <option value="all">Dùng chung (All)</option>
                  <option value="tiktok">Chỉ TikTok</option>
                  <option value="meta">Chỉ Fanpage (Meta)</option>
                </select>
              </Field>
              <label className={buttonClass("outline", "sm")}>
                <Upload />
                Nạp từ file (.txt/.md/.csv)
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    if (!docName) setDocName(file.name.replace(/\.[^.]+$/, ""));
                    setDocContent(text);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <Field label="Nội dung tài liệu">
              <textarea
                rows={6}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder={"Q: Câu hỏi mẫu?\nA: Câu trả lời chuẩn của shop."}
                className="field"
              />
            </Field>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pending || !docContent.trim()}
                className={buttonClass("primary", "sm")}
                onClick={() => {
                  setDocMsg("");
                  startTransition(async () => {
                    await saveKbDocAction({
                      id: editingDocId || undefined,
                      name: docName || "Tài liệu mới",
                      channel: docChannel,
                      content: docContent,
                    });
                    setEditingDocId(null);
                    setDocName("");
                    setDocChannel("all");
                    setDocContent("");
                    setDocMsg("Đã lưu tài liệu.");
                    router.refresh();
                  });
                }}
              >
                <Plus />
                {editingDocId ? "Cập nhật tài liệu" : "Thêm tài liệu"}
              </button>
              {editingDocId ? (
                <button
                  type="button"
                  className={buttonClass("outline", "sm")}
                  onClick={() => {
                    setEditingDocId(null);
                    setDocName("");
                    setDocContent("");
                  }}
                >
                  Hủy sửa
                </button>
              ) : null}
              {docMsg ? <span className="text-xs text-muted">{docMsg}</span> : null}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {initialConfig.kbDocs.map((d) => (
              <div key={d.id} className="flex items-start justify-between gap-4 rounded-xl border border-hairline-soft p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">{d.name}</strong>
                    <Badge>{channelLabel(d.channel)}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted">{d.content}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className={buttonClass("outline", "sm")}
                    onClick={() => {
                      setEditingDocId(d.id);
                      setDocName(d.name);
                      setDocChannel(d.channel || "all");
                      setDocContent(d.content);
                    }}
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    className={buttonClass("ghost", "sm")}
                    aria-label="Xóa tài liệu"
                    onClick={() =>
                      startTransition(async () => {
                        await deleteKbDocAction(d.id);
                        router.refresh();
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Order Format Rules for Sheet & External Orders */}
      <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
        <div>
          <SectionTitle title="Định dạng Đơn đổi &amp; Đơn ngoài." />
          <p className="text-sm text-muted">
            Quy định cách tự động điền Tên KH, Trạng thái, COD và Tiền cọc khi lên đơn từ Extension hoặc đồng bộ sang Google Sheet.
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
            <strong className="text-sm">1. Đổi hàng bình thường (lỗi/nhu cầu phía khách)</strong>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Tiền tố Tên KH">
                <input
                  value={orderRules.normalExchangePrefix}
                  onChange={(e) => setOrderRules({ ...orderRules, normalExchangePrefix: e.target.value })}
                  className="field"
                />
              </Field>
              <Field label="COD (đ)">
                <input
                  type="number"
                  value={orderRules.normalExchangeCod}
                  onChange={(e) => setOrderRules({ ...orderRules, normalExchangeCod: Number(e.target.value) || 0 })}
                  className="field num"
                />
              </Field>
              <Field label="Trạng thái Sheet" className="sm:col-span-3">
                <input
                  value={orderRules.normalExchangeStatus}
                  onChange={(e) => setOrderRules({ ...orderRules, normalExchangeStatus: e.target.value })}
                  className="field"
                />
              </Field>
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
            <strong className="text-sm">2. Đổi do lỗi shop (rách, lỗi, sai màu/mẫu)</strong>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Tiền tố Tên KH">
                <input
                  value={orderRules.faultExchangePrefix}
                  onChange={(e) => setOrderRules({ ...orderRules, faultExchangePrefix: e.target.value })}
                  className="field"
                />
              </Field>
              <Field label="COD (đ)">
                <input
                  type="number"
                  value={orderRules.faultExchangeCod}
                  onChange={(e) => setOrderRules({ ...orderRules, faultExchangeCod: Number(e.target.value) || 0 })}
                  className="field num"
                />
              </Field>
              <Field label="Trạng thái Sheet" className="sm:col-span-3">
                <input
                  value={orderRules.faultExchangeStatus}
                  onChange={(e) => setOrderRules({ ...orderRules, faultExchangeStatus: e.target.value })}
                  className="field"
                />
              </Field>
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-hairline-soft bg-canvas-soft p-4">
            <strong className="text-sm">3. Đơn ngoài sàn mới</strong>
            <p className="text-xs text-muted">
              Tên KH giữ nguyên, COD tự tính = Giá sản phẩm - Tiền cọc, cột Cọc Tiền ghi số tiền cọc.
            </p>
            <Field label="Trạng thái Sheet (để trống = không ghi gì)">
              <input
                value={orderRules.newExternalStatus}
                onChange={(e) => setOrderRules({ ...orderRules, newExternalStatus: e.target.value })}
                placeholder="Để trống"
                className="field"
              />
            </Field>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={pending}
              className={buttonClass("primary")}
              onClick={() => {
                setOrderRulesMsg("");
                startTransition(async () => {
                  await saveOrderFormatRulesAction(orderRules);
                  setOrderRulesMsg("Đã lưu quy tắc định dạng đơn hàng.");
                  router.refresh();
                });
              }}
            >
              Lưu quy tắc đơn hàng
            </button>
            {orderRulesMsg ? <span className="text-xs text-muted">{orderRulesMsg}</span> : null}
          </div>
        </div>
      </section>
    </div>
  );
}
