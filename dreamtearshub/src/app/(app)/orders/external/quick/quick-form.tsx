"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AlertTriangle, Check, Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { Badge, Field, buttonClass } from "@/components/ui";
import { orderChannels } from "@/lib/labels";
import { normalizePhone } from "@/lib/order-paste";
import { buildSkuIndex, matchItem, quickKinds, type QuickCatalogItem, type QuickDraft, type QuickKind } from "@/lib/quick-order-types";
import { createQuickOrders, readQuickOrders } from "./actions";

const nf = new Intl.NumberFormat("vi-VN");
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;

type Koc = { id: number; nickname: string; channelId: string };

const EXAMPLE = [
  "TÊN KH\tSĐT\tĐỊA CHỈ\tSP\tSL\tTRẠNG THÁI\tCOD",
  "DT20 - Nhi\t0905047809\t394 Đinh Tiên Hoàng, Phú Xuân, Huế\tNW6 - Xám - XL\t1\tĐơn giao hàng 1 phần, vui lòng gọi lại shop\t500000",
  "DREAM TEARS - khangntk02\t0971132865\tTòa A3 Lumiere Smart City, phường Tây Mỗ, Hà Nội\tLT11 - Đen - L (Hàng cao cấp)\t1\tChưa có thông tin\t1",
].join("\n");

function problemsOf(d: QuickDraft, matched: boolean[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!d.customerName.trim()) errors.push("Thiếu tên khách");
  if (!d.items.some((i) => i.text.trim() || i.variantId)) errors.push("Thiếu sản phẩm");
  const phone = normalizePhone(d.phone);
  if (!phone) warnings.push("Thiếu SĐT");
  else if (phone.length !== 10) warnings.push("SĐT không đủ 10 số");
  const unmatched = matched.filter((m) => !m).length;
  if (unmatched) warnings.push(`${unmatched} sản phẩm chưa khớp kho (lưu tên tự do, giá 0)`);
  if (d.kind === "KOC" && !d.kocId) warnings.push(`Chưa tìm thấy KOC “${d.kocHandle ?? ""}”`);
  if (d.kind === "SALE" && d.codMissing) warnings.push("Không có COD");
  if (d.duplicateOf) warnings.push(`Trùng SĐT với đơn ${d.duplicateOf} cùng ngày`);
  return { errors, warnings };
}

export function QuickOrderForm({ date, catalog, kocs, aiReady }: { date: string; catalog: QuickCatalogItem[]; kocs: Koc[]; aiReady: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [orderDate, setOrderDate] = useState(date);
  const [channel, setChannel] = useState("Facebook");
  const [saveCustomers, setSaveCustomers] = useState(true);
  const [kocList, setKocList] = useState(kocs);
  const [drafts, setDrafts] = useState<QuickDraft[]>([]);
  const [source, setSource] = useState<"rules" | "ai" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();

  const index = useMemo(() => buildSkuIndex(catalog), [catalog]);
  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);

  const read = (mode: "auto" | "ai") => {
    setError(null);
    startReading(async () => {
      const result = await readQuickOrders(text, mode, orderDate);
      if (result.error !== undefined) {
        setError(result.error);
        return;
      }
      setDrafts(result.drafts);
      setSource(result.source);
      if (result.newKocs?.length) {
        setKocList((prev) => {
          const ids = new Set(prev.map((k) => k.id));
          const additions = result.newKocs!.filter((k) => !ids.has(k.id));
          return [...prev, ...additions];
        });
      }
    });
  };

  const update = (key: string, patch: Partial<QuickDraft>) => setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const updateItem = (d: QuickDraft, idx: number, patch: Partial<QuickDraft["items"][number]>) =>
    update(d.key, { items: d.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
  const pickItem = (d: QuickDraft, idx: number, value: string) => {
    updateItem(d, idx, { text: value, variantId: matchItem(value, index)?.item.id ?? null });
  };

  const rows = drafts.map((d) => ({ d, ...problemsOf(d, d.items.map((i) => Boolean(i.variantId && byId.has(i.variantId)))) }));
  const chosen = rows.filter((r) => r.d.include);
  const blocked = chosen.filter((r) => r.errors.length).length;
  const sum = (kind: QuickKind) => chosen.filter((r) => r.d.kind === kind).reduce((s, r) => s + r.d.cod, 0);
  const countOf = (kind: QuickKind) => chosen.filter((r) => r.d.kind === kind).length;

  const submit = () => {
    setError(null);
    startSaving(async () => {
      const result = await createQuickOrders({
        orderDate,
        channel,
        saveCustomers,
        drafts: chosen.map(({ d }) => ({
          customerName: d.customerName,
          phone: d.phone,
          address: d.address,
          kind: d.kind,
          exchangeFee: d.exchangeFee,
          kocId: d.kocId,
          customerId: d.customerId,
          cod: d.kind === "KOC" ? 0 : d.cod,
          note: d.note,
          items: d.items.filter((i) => i.text.trim() || i.variantId),
        })),
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.push(`/orders/external?date=${result.date}`);
    });
  };

  return (
    <div className="flex flex-col gap-10">
      <datalist id="quick-catalog">
        {catalog.map((c) => (
          <option key={c.id} value={c.label} label={[c.sku, `${nf.format(c.price)} ₫`, `tồn ${nf.format(c.stock)}`].filter(Boolean).join(" · ")} />
        ))}
      </datalist>

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={drafts.length ? 5 : 11}
            spellCheck={false}
            placeholder={"Copy các dòng từ Excel / Google Sheet (kèm dòng tiêu đề) rồi dán vào đây.\n\nVí dụ:\n" + EXAMPLE.replace(/\t/g, "   ")}
            aria-label="Dữ liệu đơn hàng"
            className="field min-h-0 font-mono text-[13px] leading-relaxed"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => read("auto")} disabled={reading || !text.trim()} className={buttonClass("primary")}>
              <Wand2 /> {reading ? "Đang đọc…" : "Đọc dữ liệu"}
            </button>
            <button
              type="button"
              onClick={() => read("ai")}
              disabled={reading || !text.trim() || !aiReady}
              className={buttonClass("outline")}
              title={aiReady ? "Dùng Gemini cho tin nhắn / dữ liệu không theo bảng" : "Chưa cấu hình Gemini"}
            >
              <Sparkles /> Đọc bằng AI
            </button>
            {!aiReady ? (
              <span className="text-xs text-muted">
                AI chưa bật · <Link href="/settings" className="font-semibold underline">Cài đặt</Link>
              </span>
            ) : null}
            {!text ? (
              <button type="button" onClick={() => setText(EXAMPLE)} className="text-xs font-semibold text-muted underline">
                Dán thử ví dụ
              </button>
            ) : null}
          </div>
          {error ? <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p> : null}
        </div>

        <aside className="flex flex-col gap-4 rounded-md bg-canvas-soft p-5 text-sm">
          <div>
            <h2 className="font-semibold">Quy ước tên khách</h2>
            <ul className="mt-2 flex flex-col gap-1.5 text-[13px] text-muted">
              <li><b className="text-ink">DT20 - Tên</b>: đổi trả, phí 20k (DT30 = 30k…)</li>
              <li><b className="text-ink">DT - Tên</b>: đổi trả miễn phí, COD 0đ</li>
              <li><b className="text-ink">DREAM TEARS - kênh</b>: gửi mẫu KOC, COD 0đ, tự chuyển tiến độ chiến dịch sang “Đã gửi mẫu”</li>
            </ul>
            <p className="mt-2 text-xs text-muted">Đơn đổi trả được tính riêng, không cộng vào doanh số. Cột SP khớp theo SKU người bán trong menu Sản phẩm.</p>
          </div>
          <Field label="Ngày đơn">
            <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="field bg-canvas" />
          </Field>
          <Field label="Kênh bán">
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="field bg-canvas">
              {orderChannels.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={saveCustomers} onChange={(e) => setSaveCustomers(e.target.checked)} className="mt-0.5 size-4 accent-ink" />
            <span>Lưu khách mới vào danh sách khách hàng <span className="block text-xs text-muted">Khách đã có (trùng SĐT) luôn được gắn vào đơn.</span></span>
          </label>
        </aside>
      </section>

      {drafts.length ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-h4 font-[650]">
                {chosen.length}/{drafts.length} đơn sẽ được tạo
              </h2>
              <p className="num mt-1 text-sm text-muted">
                Bán {countOf("SALE")} đơn · COD {nf.format(sum("SALE"))} ₫ · Đổi trả {countOf("EXCHANGE")} đơn · {nf.format(sum("EXCHANGE"))} ₫ · Gửi KOC {countOf("KOC")} đơn
                {source === "ai" ? " · đọc bằng AI, hãy kiểm tra kỹ" : ""}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={chosen.length === drafts.length}
                onChange={(e) => setDrafts((list) => list.map((d) => ({ ...d, include: e.target.checked })))}
                className="size-4 accent-ink"
              />
              Chọn tất cả
            </label>
          </div>

          {rows.map(({ d, errors, warnings }, n) => (
            <article
              key={d.key}
              className={clsx(
                "grid gap-5 rounded-md border p-5 transition-opacity lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_230px]",
                d.include ? "border-hairline" : "border-hairline-soft opacity-50",
                d.include && errors.length ? "border-danger" : null,
              )}
            >
              <div className="flex min-w-0 flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input type="checkbox" checked={d.include} onChange={(e) => update(d.key, { include: e.target.checked })} aria-label={`Chọn đơn ${n + 1}`} className="size-4 accent-ink" />
                  <span className="num text-xs font-semibold text-muted">#{n + 1}</span>
                  <select
                    value={d.kind}
                    onChange={(e) => update(d.key, { kind: e.target.value as QuickKind })}
                    aria-label="Loại đơn"
                    className="field h-8 min-h-8 w-auto rounded-full py-0 text-xs font-semibold"
                  >
                    {Object.entries(quickKinds).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                  {d.kind === "EXCHANGE" ? (
                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      phí
                      <input
                        value={d.exchangeFee ? nf.format(d.exchangeFee) : ""}
                        onChange={(e) => update(d.key, { exchangeFee: digits(e.target.value) })}
                        inputMode="numeric"
                        placeholder="0"
                        aria-label="Phí đổi trả"
                        className="field num h-8 min-h-8 w-24 py-0 text-right text-xs"
                      />
                    </label>
                  ) : null}
                  {d.customerLabel ? <Badge tone="success">Khách cũ</Badge> : null}
                </div>
                <input value={d.customerName} onChange={(e) => update(d.key, { customerName: e.target.value })} aria-label="Tên khách" placeholder="Tên khách" className="field font-semibold" />
                {d.rawName && d.rawName !== d.customerName ? <span className="-mt-1 px-1 text-xs text-muted">Gốc: {d.rawName}</span> : null}
                <input value={d.phone} onChange={(e) => update(d.key, { phone: e.target.value, customerId: null, customerLabel: null })} inputMode="tel" aria-label="Số điện thoại" placeholder="SĐT" className="field num" />
                <textarea value={d.address} onChange={(e) => update(d.key, { address: e.target.value })} rows={2} aria-label="Địa chỉ" placeholder="Địa chỉ" className="field text-[13px]" />
                {d.kind === "KOC" ? (
                  <select value={d.kocId ?? ""} onChange={(e) => update(d.key, { kocId: Number(e.target.value) || null })} aria-label="KOC" className="field">
                    <option value="">Chọn KOC…</option>
                    {kocList.map((k) => (
                      <option key={k.id} value={k.id}>{k.nickname} (@{k.channelId})</option>
                    ))}
                  </select>
                ) : null}
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <span className="text-xs font-semibold text-muted">Sản phẩm</span>
                {d.items.map((item, idx) => {
                  const variant = item.variantId ? byId.get(item.variantId) : undefined;
                  return (
                    <div key={idx}>
                      <div className="grid grid-cols-[minmax(0,1fr)_64px_36px] gap-2">
                        <input
                          value={item.text}
                          list="quick-catalog"
                          onChange={(e) => pickItem(d, idx, e.target.value)}
                          aria-label="Sản phẩm"
                          placeholder="SKU hoặc tên sản phẩm"
                          className={clsx("field text-[13px]", !variant && item.text ? "border-warning" : null)}
                        />
                        <input
                          value={item.quantity}
                          onChange={(e) => updateItem(d, idx, { quantity: Math.max(1, digits(e.target.value) || 1) })}
                          inputMode="numeric"
                          aria-label="Số lượng"
                          className="field num text-center"
                        />
                        <button
                          type="button"
                          aria-label="Xóa sản phẩm"
                          disabled={d.items.length === 1}
                          onClick={() => update(d.key, { items: d.items.filter((_, i) => i !== idx) })}
                          className={buttonClass("ghost", "sm", "size-10 px-0 text-muted")}
                        >
                          <Trash2 />
                        </button>
                      </div>
                      <p className={clsx("mt-1 px-1 text-xs", variant ? "text-muted" : "text-warning")}>
                        {variant ? (
                          <>
                            <Check className="mr-1 inline size-3.5 text-success" />
                            {[variant.sku, `${nf.format(variant.price)} ₫`, `tồn ${nf.format(variant.stock)}`].filter(Boolean).join(" · ")}
                          </>
                        ) : item.text ? (
                          "Chưa khớp sản phẩm trong kho"
                        ) : null}
                      </p>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => update(d.key, { items: [...d.items, { text: "", quantity: 1, variantId: null }] })}
                  className={buttonClass("soft", "sm", "self-start")}
                >
                  <Plus /> Thêm sản phẩm
                </button>
              </div>

              <div className="flex flex-col gap-2.5">
                <Field label={d.kind === "KOC" ? "COD (gửi KOC = 0đ)" : "COD"}>
                  <input
                    value={d.kind === "KOC" ? "0" : d.cod ? nf.format(d.cod) : ""}
                    disabled={d.kind === "KOC"}
                    onChange={(e) => update(d.key, { cod: digits(e.target.value), codMissing: false })}
                    inputMode="numeric"
                    placeholder="0"
                    className="field num text-right font-semibold"
                  />
                </Field>
                <Field label="Ghi chú">
                  <textarea value={d.note} onChange={(e) => update(d.key, { note: e.target.value })} rows={2} className="field text-[13px]" />
                </Field>
                {errors.length || warnings.length ? (
                  <ul className="flex flex-col gap-1 text-xs">
                    {errors.map((w) => (
                      <li key={w} className="flex gap-1.5 font-semibold text-danger"><AlertTriangle className="mt-px size-3.5 shrink-0" />{w}</li>
                    ))}
                    {warnings.map((w) => (
                      <li key={w} className="flex gap-1.5 text-warning"><AlertTriangle className="mt-px size-3.5 shrink-0" />{w}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </article>
          ))}

          <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-4 rounded-md bg-ink px-5 py-4 text-white shadow-lg">
            <span className="num mr-auto text-sm text-white/80">
              {blocked ? `${blocked} đơn đang thiếu tên hoặc sản phẩm` : `Ngày ${orderDate.split("-").reverse().join("/")} · kênh ${channel}`}
            </span>
            <button type="button" onClick={() => setDrafts([])} className="text-sm font-semibold text-white/80 underline">
              Hủy
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={saving || chosen.length === 0 || blocked > 0}
              className={buttonClass("outline", "md", "border-transparent")}
            >
              {saving ? "Đang tạo…" : `Tạo ${chosen.length} đơn`}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
