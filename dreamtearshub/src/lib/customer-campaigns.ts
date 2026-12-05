import { db } from "@/lib/db";
import { addMonths, startOfMonth } from "@/lib/format";
import { REVENUE_WHERE } from "@/lib/labels";
import type { CustomerCampaign } from "@/generated/prisma/client";

export type Qualification = {
  customerId: number;
  name: string;
  phone: string | null;
  ownerName: string;
  revenue: number;
  orders: number;
  value: number;
  progress: number;
  qualified: boolean;
};

/**
 * Progress of every customer toward a campaign for the month containing `month`.
 * `ownerId` limits the result to one marketing account's customers.
 */
export async function evaluateCampaign(
  campaign: CustomerCampaign,
  month: Date,
  ownerId?: number,
): Promise<Qualification[]> {
  const from = startOfMonth(month);
  const to = addMonths(from, 1);
  const monthly = campaign.metric !== "TOTAL_REVENUE";

  const grouped = await db.order.groupBy({
    by: ["customerId"],
    where: {
      customerId: { not: null },
      ...REVENUE_WHERE,
      ...(monthly ? { orderDate: { gte: from, lt: to } } : {}),
      customer: {
        ...(ownerId ? { ownerId } : {}),
        ...(campaign.customerType ? { type: campaign.customerType } : {}),
      },
    },
    _sum: { total: true },
    _count: { _all: true },
  });

  if (grouped.length === 0) return [];

  const customers = await db.customer.findMany({
    where: { id: { in: grouped.map((g) => g.customerId!) } },
    select: { id: true, name: true, phone: true, owner: { select: { name: true } } },
  });
  const byId = new Map(customers.map((c) => [c.id, c]));

  return grouped
    .map((g) => {
      const customer = byId.get(g.customerId!);
      const revenue = g._sum.total ?? 0;
      const orders = g._count._all;
      const value = campaign.metric === "MONTHLY_ORDERS" ? orders : revenue;
      return {
        customerId: g.customerId!,
        name: customer?.name ?? "—",
        phone: customer?.phone ?? null,
        ownerName: customer?.owner.name ?? "—",
        revenue,
        orders,
        value,
        progress: campaign.threshold > 0 ? Math.min(1, value / campaign.threshold) : 1,
        qualified: value >= campaign.threshold,
      };
    })
    .sort((a, b) => b.value - a.value);
}

export function campaignActiveOn(campaign: CustomerCampaign, date: Date) {
  if (!campaign.active) return false;
  if (campaign.startDate && date < campaign.startDate) return false;
  if (campaign.endDate && date > campaign.endDate) return false;
  return true;
}
