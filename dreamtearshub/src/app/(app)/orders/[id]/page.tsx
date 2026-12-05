import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatDateTime, toDateInput } from "@/lib/format";
import { orderStatus } from "@/lib/labels";
import { LabelBadge, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteOrder, saveOrder } from "../actions";
import { OrderForm } from "../order-form";
import { getOrderFormOptions } from "../form-options";

export const metadata: Metadata = { title: "Sửa đơn" };

export default async function EditOrderPage({ params }: PageProps<"/orders/[id]">) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const order = await db.order.findUnique({ where: { id }, include: { items: true, owner: { select: { name: true } } } });
  if (!order || (!isAdmin(user) && order.ownerId !== user.id)) notFound();

  const options = await getOrderFormOptions(user);
  if (order.customerId && !options.customers.some((c) => c.id === order.customerId) && order.customerName) {
    options.customers.unshift({ id: order.customerId, name: order.customerName, phone: order.phone, address: order.address, type: "RETAIL", tier: null });
  }

  return (
    <>
      <Link href={`/orders/external?date=${toDateInput(order.orderDate)}`} className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Đơn ngoài
      </Link>
      <PageHeader
        title={`Đơn ${order.code}.`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <LabelBadge map={orderStatus} value={order.status} />
            <span>Tạo lúc {formatDateTime(order.createdAt)} · phụ trách {order.owner.name}</span>
          </span>
        }
        actions={
          <ConfirmButton action={deleteOrder.bind(null, order.id)} message={`Xóa đơn ${order.code}?`} size="md">
            <Trash2 /> Xóa đơn
          </ConfirmButton>
        }
      />
      <OrderForm
        action={saveOrder.bind(null, order.id)}
        cancelHref={`/orders/external?date=${toDateInput(order.orderDate)}`}
        {...options}
        initial={{
          orderDate: toDateInput(order.orderDate),
          customerId: order.customerId,
          customerName: order.customerName,
          phone: order.phone ?? "",
          address: order.address ?? "",
          channel: order.channel,
          paymentMethod: order.paymentMethod,
          status: order.status,
          shippingFee: order.shippingFee,
          discount: order.discount,
          kocId: order.kocId,
          isKoc: order.isKoc,
          isWholesale: order.isWholesale,
          isExchange: order.isExchange,
          exchangeFee: order.exchangeFee,
          ownerId: order.ownerId,
          note: order.note ?? "",
          items: order.items,
        }}
      />
    </>
  );
}
