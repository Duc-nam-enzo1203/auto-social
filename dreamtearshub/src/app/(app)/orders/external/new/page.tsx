import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { parseDateInput, toDateInput } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { saveOrder } from "../../actions";
import { OrderForm } from "../../order-form";
import { getOrderFormOptions } from "../../form-options";

export const metadata: Metadata = { title: "Lên đơn ngoài" };

export default async function NewOrderPage({ searchParams }: PageProps<"/orders/external/new">) {
  const user = await requireUser();
  const sp = await searchParams;
  const date = parseDateInput(typeof sp.date === "string" ? sp.date : null) ?? new Date();
  const customerId = Number(sp.customer) || null;

  const options = await getOrderFormOptions(user);
  const customer = customerId ? options.customers.find((c) => c.id === customerId) : undefined;
  const lastOrder = customer
    ? await db.order.findFirst({ where: { customerId: customer.id }, orderBy: { orderDate: "desc" }, select: { channel: true, paymentMethod: true } })
    : null;

  return (
    <>
      <Link href={`/orders/external?date=${toDateInput(date)}`} className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Đơn ngoài
      </Link>
      <PageHeader title="Lên đơn ngoài." description="Đơn bán qua Facebook, Zalo, gọi điện… ngoài sàn. Khách mới sẽ tự được lưu vào danh sách khách hàng của bạn." />
      <OrderForm
        action={saveOrder.bind(null, null)}
        cancelHref={`/orders/external?date=${toDateInput(date)}`}
        {...options}
        initial={{
          orderDate: toDateInput(date),
          customerId: customer?.id ?? null,
          customerName: customer?.name ?? "",
          phone: customer?.phone ?? "",
          address: customer?.address ?? "",
          channel: lastOrder?.channel ?? "Facebook",
          paymentMethod: lastOrder?.paymentMethod ?? "COD",
          status: "NEW",
          shippingFee: 0,
          discount: 0,
          kocId: null,
          isKoc: false,
          isWholesale: customer?.type === "WHOLESALE",
          isExchange: false,
          exchangeFee: 0,
          ownerId: user.id,
          note: "",
          items: [],
        }}
      />
    </>
  );
}
