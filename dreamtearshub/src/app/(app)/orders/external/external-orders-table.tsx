"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Check, Pencil, SlidersHorizontal, Trash2, X } from "lucide-react";
import { formatVnd } from "@/lib/format";
import { orderChannels, orderStatus, paymentMethods } from "@/lib/labels";
import { Button, OrderKindBadge, Table, Td, Th, buttonClass } from "@/components/ui";
import { InlineStatus } from "@/components/client/inline-status";
import { CopyText } from "@/components/client/copy-text";
import { bulkDeleteOrders, bulkUpdateOrders, setOrderStatus, type BulkOrderPatch } from "../actions";

export type ExternalOrderRow = {
  id: number;
  customerId: number | null;
  customerName: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  total: number;
  paymentMethod: string;
  status: string;
  isExchange: boolean;
  exchangeFee: number;
  isKoc: boolean;
  items: Array<{ id: number; productName: string; quantity: number }>;
  koc: { id: number; nickname: string } | null;
  owner: { name: string };
};

export function ExternalOrdersTable({
  orders,
  isAdmin,
  owners,
  dayKey,
}: {
  orders: ExternalOrderRow[];
  isAdmin: boolean;
  owners: Array<{ id: number; name: string }>;
  dayKey: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [lastAnchorIndex, setLastAnchorIndex] = useState<number | null>(null);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: "success" | "danger" } | null>(null);

  // Bulk edit fields
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkPaymentMethod, setBulkPaymentMethod] = useState("");
  const [bulkChannel, setBulkChannel] = useState("");
  const [bulkOrderDate, setBulkOrderDate] = useState("");
  const [bulkOwnerId, setBulkOwnerId] = useState("");
  const [bulkExchangeMode, setBulkExchangeMode] = useState("");

  const visibleIds = useMemo(() => new Set(orders.map((o) => o.id)), [orders]);
  const activeSelectedIds = useMemo(
    () => [...selectedIds].filter((id) => visibleIds.has(id)),
    [selectedIds, visibleIds],
  );

  const allSelected = orders.length > 0 && activeSelectedIds.length === orders.length;
  const someSelected = activeSelectedIds.length > 0 && !allSelected;
  const masterCheckboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  function toggleAll() {
    setFeedback(null);
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(orders.map((o) => o.id)));
    }
    setLastAnchorIndex(null);
  }

  function toggleRow(index: number, id: number, shiftKey: boolean) {
    setFeedback(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastAnchorIndex !== null && lastAnchorIndex >= 0 && lastAnchorIndex < orders.length) {
        const start = Math.min(lastAnchorIndex, index);
        const end = Math.max(lastAnchorIndex, index);
        const targetChecked = !prev.has(id);
        for (let i = start; i <= end; i++) {
          if (targetChecked) next.add(orders[i].id);
          else next.delete(orders[i].id);
        }
      } else {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    setLastAnchorIndex(index);
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setLastAnchorIndex(null);
    setShowBulkEdit(false);
  }

  function resetBulkFields() {
    setBulkStatus("");
    setBulkPaymentMethod("");
    setBulkChannel("");
    setBulkOrderDate("");
    setBulkOwnerId("");
    setBulkExchangeMode("");
  }

  function handleQuickStatus(nextStatus: string) {
    if (!nextStatus || activeSelectedIds.length === 0) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await bulkUpdateOrders(activeSelectedIds, { status: nextStatus });
      if ("error" in res && res.error) {
        setFeedback({ text: res.error, tone: "danger" });
        return;
      }
      setFeedback({
        text: `Đã đổi trạng thái ${res.updated} đơn sang "${orderStatus[nextStatus]?.label ?? nextStatus}".`,
        tone: "success",
      });
      clearSelection();
      router.refresh();
    });
  }

  function handleBulkEditSubmit() {
    if (activeSelectedIds.length === 0) return;
    const patch: BulkOrderPatch = {};
    if (bulkStatus) patch.status = bulkStatus;
    if (bulkPaymentMethod) patch.paymentMethod = bulkPaymentMethod;
    if (bulkChannel) patch.channel = bulkChannel;
    if (bulkOrderDate) patch.orderDate = bulkOrderDate;
    if (bulkOwnerId) patch.ownerId = Number(bulkOwnerId);
    if (bulkExchangeMode === "normal") {
      patch.isExchange = false;
      patch.exchangeFee = 0;
    } else if (bulkExchangeMode === "exchange_20k") {
      patch.isExchange = true;
      patch.exchangeFee = 20000;
    } else if (bulkExchangeMode === "exchange_free") {
      patch.isExchange = true;
      patch.exchangeFee = 0;
    }

    if (Object.keys(patch).length === 0) {
      setFeedback({ text: "Chọn ít nhất 1 thông tin muốn sửa.", tone: "danger" });
      return;
    }

    setFeedback(null);
    startTransition(async () => {
      const res = await bulkUpdateOrders(activeSelectedIds, patch);
      if ("error" in res && res.error) {
        setFeedback({ text: res.error, tone: "danger" });
        return;
      }
      setFeedback({ text: `Đã cập nhật ${res.updated} đơn.`, tone: "success" });
      resetBulkFields();
      clearSelection();
      router.refresh();
    });
  }

  function handleBulkDelete() {
    if (activeSelectedIds.length === 0) return;
    const ok = window.confirm(
      `Xóa ${activeSelectedIds.length} đơn đã chọn?\nHành động này không thể hoàn tác.`,
    );
    if (!ok) return;

    setFeedback(null);
    startTransition(async () => {
      const res = await bulkDeleteOrders(activeSelectedIds);
      if ("error" in res && res.error) {
        setFeedback({ text: res.error, tone: "danger" });
        return;
      }
      setFeedback({ text: `Đã xóa ${res.deleted} đơn.`, tone: "success" });
      clearSelection();
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {feedback ? (
        <div
          className={clsx(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm font-medium",
            feedback.tone === "danger"
              ? "border-danger/30 bg-danger-soft text-danger"
              : "border-success/30 bg-success-soft text-success",
          )}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-full p-1 opacity-75 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}

      {activeSelectedIds.length > 0 ? (
        <div className="sticky top-3 z-20 rounded-2xl border border-hairline bg-canvas/95 p-3 shadow-sm backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-8 items-center rounded-full bg-ink px-3 text-xs font-semibold text-white">
                Đã chọn {activeSelectedIds.length}/{orders.length} đơn
              </span>
              {!allSelected ? (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(orders.map((o) => o.id)))}
                  className="text-xs font-semibold text-ink underline-offset-2 hover:underline"
                >
                  Chọn tất cả ({orders.length})
                </button>
              ) : null}
              <button
                type="button"
                onClick={clearSelection}
                className="text-xs font-medium text-muted hover:text-ink"
              >
                Bỏ chọn
              </button>
              <span className="hidden text-xs text-faint sm:inline">· Giữ Shift để chọn nhiều dòng liền nhau</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Đổi trạng thái hàng loạt"
                value=""
                disabled={pending}
                onChange={(e) => handleQuickStatus(e.target.value)}
                className="field h-9 min-h-9 w-auto rounded-full py-0 pr-8 text-[13px] font-semibold"
              >
                <option value="">Đổi trạng thái...</option>
                {Object.entries(orderStatus).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v.label}
                  </option>
                ))}
              </select>

              <Button
                variant={showBulkEdit ? "primary" : "outline"}
                size="sm"
                disabled={pending}
                onClick={() => setShowBulkEdit((v) => !v)}
              >
                <SlidersHorizontal /> Sửa hàng loạt
              </Button>

              <Button
                variant="danger"
                size="sm"
                disabled={pending}
                onClick={handleBulkDelete}
                className="border border-danger/25 bg-danger-soft/60"
              >
                <Trash2 /> Xóa ({activeSelectedIds.length})
              </Button>
            </div>
          </div>

          {showBulkEdit ? (
            <div className="mt-3 border-t border-hairline-soft pt-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  Trạng thái
                  <select
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value)}
                    className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                  >
                    <option value="">— Giữ nguyên —</option>
                    {Object.entries(orderStatus).map(([key, v]) => (
                      <option key={key} value={key}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  Thanh toán
                  <select
                    value={bulkPaymentMethod}
                    onChange={(e) => setBulkPaymentMethod(e.target.value)}
                    className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                  >
                    <option value="">— Giữ nguyên —</option>
                    {Object.entries(paymentMethods).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  Kênh bán
                  <select
                    value={bulkChannel}
                    onChange={(e) => setBulkChannel(e.target.value)}
                    className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                  >
                    <option value="">— Giữ nguyên —</option>
                    {orderChannels.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  Chuyển sang ngày
                  <input
                    type="date"
                    value={bulkOrderDate}
                    placeholder={dayKey}
                    onChange={(e) => setBulkOrderDate(e.target.value)}
                    className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  Loại đơn
                  <select
                    value={bulkExchangeMode}
                    onChange={(e) => setBulkExchangeMode(e.target.value)}
                    className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                  >
                    <option value="">— Giữ nguyên —</option>
                    <option value="normal">Đơn thường</option>
                    <option value="exchange_20k">Đổi trả (phí 20.000đ)</option>
                    <option value="exchange_free">Đổi trả (miễn phí 0đ)</option>
                  </select>
                </label>

                {isAdmin ? (
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                    Phụ trách
                    <select
                      value={bulkOwnerId}
                      onChange={(e) => setBulkOwnerId(e.target.value)}
                      className="field h-9 min-h-9 rounded-xl py-0 text-[13px] text-ink"
                    >
                      <option value="">— Giữ nguyên —</option>
                      {owners.map((o) => (
                        <option key={o.id} value={String(o.id)}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" size="sm" disabled={pending} onClick={resetBulkFields}>
                  Đặt lại
                </Button>
                <Button variant="primary" size="sm" disabled={pending} onClick={handleBulkEditSubmit}>
                  <Check /> {pending ? "Đang cập nhật..." : `Áp dụng cho ${activeSelectedIds.length} đơn`}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <Table>
        <thead>
          <tr>
            <Th className="w-10">
              <input
                ref={masterCheckboxRef}
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                aria-label="Chọn tất cả đơn"
                className="size-4 cursor-pointer rounded border-hairline accent-ink"
              />
            </Th>
            <Th>Khách hàng</Th>
            <Th>Địa chỉ</Th>
            <Th>Sản phẩm</Th>
            <Th>Ghi chú</Th>
            <Th align="right">Tổng tiền</Th>
            <Th>Trạng thái</Th>
            {isAdmin ? <Th>Phụ trách</Th> : null}
            <Th><span className="sr-only">Sửa</span></Th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o, idx) => {
            const checked = selectedIds.has(o.id);
            return (
              <tr key={o.id} className={clsx("align-top transition-colors", checked && "bg-canvas-soft/80")}>
                <Td className="w-10 pt-4">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {}}
                    onClick={(e) => toggleRow(idx, o.id, e.shiftKey)}
                    aria-label={`Chọn đơn của ${o.customerName}`}
                    className="size-4 cursor-pointer rounded border-hairline accent-ink"
                  />
                </Td>
                <Td className="min-w-[160px]">
                  {o.customerId ? (
                    <Link href={`/customers/${o.customerId}`} className="font-semibold hover:underline">
                      {o.customerName}
                    </Link>
                  ) : (
                    <span className="font-semibold">{o.customerName}</span>
                  )}
                  <span className="block text-xs text-muted">
                    {o.phone ? <CopyText value={o.phone} label="Sao chép SĐT" /> : "—"}
                  </span>
                  <OrderKindBadge order={o} className="mt-1" />
                </Td>
                <Td className="max-w-[240px] min-w-[160px] text-[13px]">
                  {o.address ? <span className="line-clamp-3">{o.address}</span> : <span className="text-faint">—</span>}
                </Td>
                <Td className="max-w-[240px]">
                  <span className="line-clamp-3">
                    {o.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}
                  </span>
                  {o.koc ? <span className="mt-0.5 block text-xs text-muted">KOC: {o.koc.nickname}</span> : null}
                </Td>
                <Td className="max-w-[220px] min-w-[140px] text-[13px]">
                  {o.note ? <span className="line-clamp-3 whitespace-pre-line">{o.note}</span> : <span className="text-faint">—</span>}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  <span className="font-semibold">{formatVnd(o.total)}</span>
                  <span className="block text-xs text-muted">{paymentMethods[o.paymentMethod] ?? o.paymentMethod}</span>
                </Td>
                <Td>
                  <InlineStatus value={o.status} map={orderStatus} action={setOrderStatus.bind(null, o.id)} />
                </Td>
                {isAdmin ? <Td className="whitespace-nowrap text-muted">{o.owner.name}</Td> : null}
                <Td align="right">
                  <Link
                    href={`/orders/${o.id}`}
                    className={buttonClass("ghost", "sm", "size-9 px-0")}
                    aria-label={`Sửa đơn của ${o.customerName}`}
                  >
                    <Pencil />
                  </Link>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
