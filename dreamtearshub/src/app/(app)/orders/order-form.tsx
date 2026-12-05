"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/forms";
import { FormMessage, SubmitButton } from "@/components/client/modal-form";
import { Field, buttonClass } from "@/components/ui";
import { orderChannels, orderStatus, paymentMethods } from "@/lib/labels";
import { kocSubtitle } from "@/lib/platforms";
import { parsePrefix, stripAccents } from "@/lib/order-paste";
import { tierDiscount } from "@/lib/loyalty-shared";
import type { CatalogItem } from "./form-options";

type Item = { key: number; variantId: number | null; productName: string; sku: string; quantity: string; price: string };
type CustomerOption = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  type: string;
  tier: { name: string; percent: number } | null;
};

export type OrderFormValues = {
  orderDate: string;
  customerId: number | null;
  customerName: string;
  phone: string;
  address: string;
  channel: string;
  paymentMethod: string;
  status: string;
  shippingFee: number;
  discount: number;
  kocId: number | null;
  isKoc: boolean;
  isWholesale: boolean;
  isExchange: boolean;
  exchangeFee: number;
  ownerId: number;
  note: string;
  items: { variantId?: number | null; productName: string; sku: string | null; quantity: number; price: number }[];
};

const nf = new Intl.NumberFormat("vi-VN");
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;

function VariantHint({ variant, wholesale, price }: { variant: CatalogItem; wholesale: boolean; price: number }) {
  const expected = wholesale ? (variant.wholesale ?? variant.price) : variant.price;
  const parts = [
    variant.sku ? `SKU ${variant.sku}` : null,
    `tồn ${nf.format(variant.stock)}`,
    wholesale && variant.wholesale === null ? "chưa có giá sỉ, đang dùng giá lẻ" : wholesale ? "giá sỉ" : "giá lẻ",
    price !== expected ? "đã sửa giá tay" : null,
  ];
  return <p className="mt-1 px-1 text-xs text-muted">{parts.filter(Boolean).join(" · ")}</p>;
}

export function OrderForm({
  action,
  initial,
  customers,
  kocs,
  owners,
  products,
  catalog,
  cancelHref,
}: {
  action: (state: ActionState, fd: FormData) => Promise<ActionState>;
  initial: OrderFormValues;
  customers: CustomerOption[];
  kocs: { id: number; nickname: string; channelId: string; platform: string }[];
  owners: { id: number; name: string }[] | null;
  products: { name: string; price: number }[];
  catalog: CatalogItem[];
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const [customerId, setCustomerId] = useState(initial.customerId ? String(initial.customerId) : "");
  const [name, setName] = useState(initial.customerName);
  const [selectedKocId, setSelectedKocId] = useState(initial.kocId ? String(initial.kocId) : "");
  const [detectedKoc, setDetectedKoc] = useState<string | null>(() => {
    const p = parsePrefix(initial.customerName);
    return p.kind === "KOC" ? p.handle : null;
  });

  const handleNameChange = (val: string) => {
    setName(val);
    const prefix = parsePrefix(val);
    if (prefix.kind === "KOC") {
      setIsKoc(true);
      setDetectedKoc(prefix.handle);
      const cleanHandle = prefix.handle.split(/[\s(;]/)[0].replace(/^@/, "").toLowerCase();
      const match = kocs.find(
        (k) =>
          stripAccents(k.channelId).toLowerCase() === cleanHandle ||
          stripAccents(k.nickname).toLowerCase() === cleanHandle,
      );
      if (match) {
        setSelectedKocId(String(match.id));
      }
    } else {
      setDetectedKoc(null);
    }
  };
  const [phone, setPhone] = useState(initial.phone);
  const [address, setAddress] = useState(initial.address);
  const [isKoc, setIsKoc] = useState(initial.isKoc);
  const [isWholesale, setIsWholesale] = useState(initial.isWholesale);
  const [isExchange, setIsExchange] = useState(initial.isExchange);
  const [shipping, setShipping] = useState(initial.shippingFee ? nf.format(initial.shippingFee) : "");
  const [discount, setDiscount] = useState(initial.discount ? nf.format(initial.discount) : "");
  const [items, setItems] = useState<Item[]>(
    (initial.items.length ? initial.items : [{ productName: "", sku: null, quantity: 1, price: 0 }]).map((i, key) => ({
      key,
      variantId: i.variantId ?? null,
      productName: i.productName,
      sku: i.sku ?? "",
      quantity: String(i.quantity),
      price: i.price ? nf.format(i.price) : "",
    })),
  );

  const tierOf = (id: string) => customers.find((c) => String(c.id) === id)?.tier ?? null;
  /** While true the discount follows the customer's tier % of the subtotal; typing a value turns it off. */
  const [autoDiscount, setAutoDiscount] = useState(() => !initial.discount && Boolean(tierOf(customerId)?.percent));

  const subtotal = useMemo(() => items.reduce((s, i) => s + digits(i.price) * (Number(i.quantity) || 0), 0), [items]);
  const tier = tierOf(customerId);
  const tierPercent = tier && !isKoc && !isExchange ? tier.percent : 0;
  const tierAmount = tierDiscount(subtotal, tierPercent);
  const discountValue = autoDiscount ? (tierAmount ? nf.format(tierAmount) : "") : discount;
  const total = Math.max(0, subtotal + digits(shipping) - digits(discountValue));
  const priceOf = useMemo(() => new Map(products.map((p) => [p.name, p.price])), [products]);
  const byLabel = useMemo(() => new Map(catalog.map((c) => [c.label, c])), [catalog]);
  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);
  const unitPrice = (c: CatalogItem, wholesale: boolean) => (wholesale ? (c.wholesale ?? c.price) : c.price);

  const update = (key: number, patch: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const pickProduct = (item: Item, productName: string) => {
    const variant = byLabel.get(productName);
    if (variant) {
      update(item.key, { productName, variantId: variant.id, sku: variant.sku ?? "", price: nf.format(unitPrice(variant, isWholesale)) });
      return;
    }
    const known = priceOf.get(productName);
    update(item.key, {
      productName,
      ...(item.variantId ? { variantId: null, sku: "" } : {}),
      ...(known && !item.price ? { price: nf.format(known) } : {}),
    });
  };

  /** Switches catalog lines between retail and wholesale price, unless the price was edited by hand. */
  const changeWholesale = (wholesale: boolean) => {
    setIsWholesale(wholesale);
    setItems((list) =>
      list.map((i) => {
        const variant = i.variantId ? byId.get(i.variantId) : undefined;
        if (!variant || digits(i.price) !== unitPrice(variant, !wholesale)) return i;
        return { ...i, price: nf.format(unitPrice(variant, wholesale)) };
      }),
    );
  };

  const pickCustomer = (value: string) => {
    setCustomerId(value);
    const c = customers.find((x) => String(x.id) === value);
    if (c) {
      setName(c.name);
      setPhone(c.phone ?? "");
      setAddress(c.address ?? "");
      changeWholesale(c.type === "WHOLESALE");
    }
    if (c?.tier?.percent) setAutoDiscount(true);
    else if (autoDiscount) {
      setAutoDiscount(false);
      setDiscount("");
    }
  };

  const payload = JSON.stringify(
    items.map((i) => ({ variantId: i.variantId, productName: i.productName, sku: i.sku, quantity: Number(i.quantity) || 1, price: digits(i.price) })),
  );

  return (
    <form action={formAction} className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_340px]">
      <input type="hidden" name="items" value={payload} />
      <input type="hidden" name="customerId" value={customerId} />

      <div className="flex min-w-0 flex-col gap-10">
        <section>
          <h2 className="mb-4 text-title font-semibold">Khách hàng</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Chọn khách đã có" className="sm:col-span-2">
              <select value={customerId} onChange={(e) => pickCustomer(e.target.value)} className="field">
                <option value="">Khách mới / nhập tay</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.phone ? ` · ${c.phone}` : ""}
                    {c.type === "WHOLESALE" ? " · sỉ" : ""}
                    {c.tier ? ` · ${c.tier.name}${c.tier.percent ? ` −${c.tier.percent}%` : ""}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tên khách" required>
              <input name="customerName" value={name} onChange={(e) => handleNameChange(e.target.value)} required className="field" />
              {detectedKoc ? (
                <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  ✨ Tự động nhận diện KOC: @{detectedKoc} — hệ thống sẽ tự động tìm thông tin và thêm vào Quản lý KOC khi lưu đơn.
                </p>
              ) : null}
            </Field>
            <Field label="Số điện thoại">
              <input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="field" />
            </Field>
            <Field label="Địa chỉ giao hàng" className="sm:col-span-2">
              <input name="address" value={address} onChange={(e) => setAddress(e.target.value)} className="field" />
            </Field>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" name="isKoc" checked={isKoc} onChange={(e) => setIsKoc(e.target.checked)} className="size-4 accent-ink" />
                Đơn KOC
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" name="isWholesale" checked={isWholesale} onChange={(e) => changeWholesale(e.target.checked)} className="size-4 accent-ink" />
                Khách sỉ <span className="font-normal text-muted">(tính giá sỉ)</span>
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" name="isExchange" checked={isExchange} onChange={(e) => setIsExchange(e.target.checked)} className="size-4 accent-ink" />
                Đơn đổi trả <span className="font-normal text-muted">(tính riêng, không vào doanh số)</span>
              </label>
              {isExchange ? (
                <label className="flex items-center gap-2 text-sm">
                  Phí đổi
                  <input
                    name="exchangeFee"
                    defaultValue={initial.exchangeFee ? nf.format(initial.exchangeFee) : ""}
                    inputMode="numeric"
                    placeholder="0"
                    className="field num h-9 min-h-9 w-28 text-right"
                  />
                </label>
              ) : null}
              {!customerId ? (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="saveCustomer" defaultChecked className="size-4 accent-ink" />
                  Lưu vào danh sách khách hàng của tôi
                </label>
              ) : null}
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-4 text-title font-semibold">Sản phẩm</h2>
          <datalist id="product-names">
            {catalog.map((c) => (
              <option key={c.id} value={c.label} label={[c.sku, `lẻ ${nf.format(c.price)}`, c.wholesale ? `sỉ ${nf.format(c.wholesale)}` : null].filter(Boolean).join(" · ")} />
            ))}
            {products.map((p) => (
              <option key={p.name} value={p.name} />
            ))}
          </datalist>
          {catalog.length === 0 ? (
            <p className="-mt-2 mb-3 text-sm text-muted">
              Mẹo: nhập danh sách ở menu <Link href="/products" className="font-semibold underline">Sản phẩm</Link> để chọn nhanh và tự điền giá lẻ / giá sỉ.
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <div className="hidden grid-cols-[minmax(0,1fr)_88px_140px_120px_40px] gap-2 px-1 text-xs font-semibold text-muted sm:grid">
              <span>Tên sản phẩm</span>
              <span>SL</span>
              <span>Đơn giá (₫)</span>
              <span className="text-right">Thành tiền</span>
              <span />
            </div>
            {items.map((item) => (
              <div key={item.key} className="grid grid-cols-[72px_minmax(0,1fr)_40px] gap-2 sm:grid-cols-[minmax(0,1fr)_88px_140px_120px_40px] sm:items-start">
                <div className="col-span-3 min-w-0 sm:col-span-1">
                  <input
                    value={item.productName}
                    list="product-names"
                    placeholder={catalog.length ? "Gõ tên hoặc SKU để chọn" : "Tên sản phẩm"}
                    aria-label="Tên sản phẩm"
                    onChange={(e) => pickProduct(item, e.target.value)}
                    className="field w-full"
                  />
                  {item.variantId && byId.has(item.variantId) ? (
                    <VariantHint variant={byId.get(item.variantId)!} wholesale={isWholesale} price={digits(item.price)} />
                  ) : null}
                </div>
                <input
                  value={item.quantity}
                  inputMode="numeric"
                  aria-label="Số lượng"
                  onChange={(e) => update(item.key, { quantity: e.target.value.replace(/[^\d]/g, "") })}
                  className="field num"
                />
                <input
                  value={item.price}
                  inputMode="numeric"
                  aria-label="Đơn giá"
                  placeholder="0"
                  onChange={(e) => {
                    const n = digits(e.target.value);
                    update(item.key, { price: n ? nf.format(n) : "" });
                  }}
                  className="field num"
                />
                <span className="num hidden h-11 items-center justify-end font-semibold sm:flex">
                  {nf.format(digits(item.price) * (Number(item.quantity) || 0))}
                </span>
                <button
                  type="button"
                  aria-label="Xóa dòng"
                  disabled={items.length === 1}
                  onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                  className={buttonClass("ghost", "sm", "mt-0.5 size-10 px-0 text-muted")}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setItems((list) => [...list, { key: Date.now(), variantId: null, productName: "", sku: "", quantity: "1", price: "" }])}
            className={buttonClass("soft", "sm", "mt-3")}
          >
            <Plus /> Thêm sản phẩm
          </button>
        </section>

        <section>
          <h2 className="mb-4 text-title font-semibold">Thông tin đơn</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Ngày đơn" required>
              <input name="orderDate" type="date" defaultValue={initial.orderDate} required className="field" />
            </Field>
            <Field label="Kênh bán">
              <select name="channel" defaultValue={initial.channel} className="field">
                {orderChannels.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Thanh toán">
              <select name="paymentMethod" defaultValue={initial.paymentMethod} className="field">
                {Object.entries(paymentMethods).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Trạng thái">
              <select name="status" defaultValue={initial.status} className="field">
                {Object.entries(orderStatus).map(([v, s]) => (
                  <option key={v} value={v}>{s.label}</option>
                ))}
              </select>
            </Field>
            <Field label="KOC" hint={isKoc ? "Đơn KOC: chiến dịch đang mời KOC này sẽ tự chuyển sang “Đã gửi mẫu”" : "Nếu đơn đến từ KOC"}>
              <select
                name="kocId"
                value={selectedKocId}
                onChange={(e) => {
                  setSelectedKocId(e.target.value);
                  if (e.target.value) setIsKoc(true);
                }}
                className="field"
              >
                <option value="">Không</option>
                {kocs.map((k) => (
                  <option key={k.id} value={k.id}>{k.nickname} ({kocSubtitle(k)})</option>
                ))}
              </select>
            </Field>
            {owners ? (
              <Field label="Tài khoản phụ trách">
                <select name="ownerId" defaultValue={initial.ownerId} className="field">
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>
          <Field label="Ghi chú" className="mt-3">
            <textarea name="note" defaultValue={initial.note} rows={2} className="field" />
          </Field>
        </section>
      </div>

      <aside className="xl:sticky xl:top-12 xl:self-start">
        <div className="rounded-md bg-canvas-soft p-6">
          <h2 className="text-title font-semibold">Thanh toán</h2>
          <dl className="num mt-5 flex flex-col gap-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Tạm tính</dt>
              <dd className="font-semibold">{nf.format(subtotal)} ₫</dd>
            </div>
            <label className="flex items-center justify-between gap-4">
              <span className="text-muted">Phí ship</span>
              <input
                name="shippingFee"
                value={shipping}
                inputMode="numeric"
                placeholder="0"
                onChange={(e) => setShipping(digits(e.target.value) ? nf.format(digits(e.target.value)) : "")}
                className="field num h-10 min-h-10 w-36 bg-canvas text-right"
              />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span className="text-muted">Giảm giá</span>
              <input
                name="discount"
                value={discountValue}
                inputMode="numeric"
                placeholder="0"
                onChange={(e) => {
                  setAutoDiscount(false);
                  setDiscount(digits(e.target.value) ? nf.format(digits(e.target.value)) : "");
                }}
                className="field num h-10 min-h-10 w-36 bg-canvas text-right"
              />
            </label>
            {tierPercent ? (
              <p className="-mt-1 text-right text-xs text-muted">
                Hạng {tier!.name} −{tierPercent}%
                {autoDiscount ? (
                  " · tự tính theo tạm tính"
                ) : digits(discountValue) !== tierAmount ? (
                  <>
                    {" · "}
                    <button type="button" onClick={() => setAutoDiscount(true)} className="font-semibold text-ink hover:underline">
                      Áp {nf.format(tierAmount)} ₫
                    </button>
                  </>
                ) : null}
              </p>
            ) : null}
            <div className="mt-2 flex items-baseline justify-between border-t border-hairline pt-4">
              <dt className="font-semibold">Tổng cộng</dt>
              <dd className="text-h4 font-[650]">{nf.format(total)} ₫</dd>
            </div>
          </dl>
          <div className="mt-6 flex flex-col gap-3">
            <FormMessage state={state} />
            <SubmitButton className="w-full">Lưu đơn</SubmitButton>
            <Link href={cancelHref} className={buttonClass("outline", "md", "w-full")}>Hủy</Link>
          </div>
        </div>
      </aside>
    </form>
  );
}
