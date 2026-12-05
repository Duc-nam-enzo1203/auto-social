import type { MemberStatus } from "@/generated/prisma/client";

export const SENT_STATUSES: MemberStatus[] = ["SAMPLE_SENT", "CONTENT_POSTED", "DONE"];

export type CampaignPricing = {
  shippingFee: number | null;
  commissionRate: number | null;
};

export type SampleLine = { quantity: number; unitValue: number };

/** A campaign member as far as sample cost is concerned. Cancelled members should be left out. */
export type MemberSamples = { status: MemberStatus; samples?: SampleLine[] };

export type CampaignTotals = {
  members: MemberSamples[];
  gmv: number;
  orders: number;
  /** Manually entered extra costs (booking, gifts…). */
  otherCost: number;
};

/** Value of the products assigned to a member, or null when none are assigned or none has a value yet. */
export function sampleValueOf(m: MemberSamples) {
  const value = m.samples?.reduce((s, x) => s + x.quantity * x.unitValue, 0) ?? 0;
  return value > 0 ? value : null;
}

/** Assigned products plus shipping; 0 while nothing is assigned. */
export function memberSampleCost(p: Pick<CampaignPricing, "shippingFee">, m: MemberSamples) {
  const value = sampleValueOf(m);
  return value === null ? 0 : value + (p.shippingFee ?? 0);
}

export function commissionOf(gmv: number, rate: number | null) {
  return rate ? Math.round((gmv * rate) / 100) : 0;
}

export function campaignEconomics(p: CampaignPricing, t: CampaignTotals) {
  const sentMembers = t.members.filter((m) => SENT_STATUSES.includes(m.status));
  const budget = t.members.reduce((s, m) => s + memberSampleCost(p, m), 0);
  const sampleCost = sentMembers.reduce((s, m) => s + memberSampleCost(p, m), 0);
  const commission = commissionOf(t.gmv, p.commissionRate);
  const totalCost = sampleCost + commission + t.otherCost;
  return {
    members: t.members.length,
    sent: sentMembers.length,
    assigned: t.members.filter((m) => sampleValueOf(m) !== null).length,
    /** Sent members whose sample cost is unknown because no product is assigned. */
    sentUnassigned: sentMembers.filter((m) => sampleValueOf(m) === null).length,
    budget,
    sampleCost,
    commission,
    totalCost,
    profit: t.gmv - totalCost,
    roi: totalCost > 0 ? t.gmv / totalCost : null,
    costPerOrder: t.orders > 0 ? Math.round(totalCost / t.orders) : null,
    gmvPerSent: sentMembers.length > 0 ? Math.round(t.gmv / sentMembers.length) : null,
  };
}

/** Cost attributed to one KOC: its sample if sent, commission on its GMV and its manual extra cost. */
export function memberCost(p: CampaignPricing, m: MemberSamples & { gmv: number; cost: number }) {
  const sample = SENT_STATUSES.includes(m.status) ? memberSampleCost(p, m) : 0;
  const commission = commissionOf(m.gmv, p.commissionRate);
  return { sample, commission, other: m.cost, total: sample + commission + m.cost };
}

export function formatRoi(roi: number | null) {
  return roi === null ? "—" : `${roi.toFixed(1).replace(".", ",")}x`;
}
