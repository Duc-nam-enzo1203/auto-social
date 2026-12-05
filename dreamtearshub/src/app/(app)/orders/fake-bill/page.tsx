import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { FakeBillClient } from "./fake-bill-client";

export const metadata: Metadata = {
  title: "Fake Bill - In tem vận chuyển",
};

export default async function FakeBillPage() {
  await requireUser();

  const recentOrders = await db.order.findMany({
    take: 50,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      code: true,
      customerName: true,
      phone: true,
      address: true,
      orderDate: true,
      total: true,
      items: {
        select: {
          productName: true,
          quantity: true,
        },
      },
    },
  });

  return <FakeBillClient recentOrders={recentOrders} />;
}
