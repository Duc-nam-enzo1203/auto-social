import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { parseDateInput, toDateInput } from "@/lib/format";
import { geminiConfigured } from "@/lib/gemini";
import { getQuickCatalog } from "@/lib/quick-orders";
import { PageHeader } from "@/components/ui";
import { QuickOrderForm } from "./quick-form";

export const metadata: Metadata = { title: "Lên đơn nhanh" };

export default async function QuickOrderPage({ searchParams }: PageProps<"/orders/external/quick">) {
  await requireUser();
  const sp = await searchParams;
  const date = parseDateInput(typeof sp.date === "string" ? sp.date : null) ?? new Date();
  const [catalog, kocs, aiReady] = await Promise.all([
    getQuickCatalog(),
    db.koc.findMany({ select: { id: true, nickname: true, channelId: true }, orderBy: { nickname: "asc" } }),
    geminiConfigured(),
  ]);

  return (
    <>
      <Link href={`/orders/external?date=${toDateInput(date)}`} className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Đơn ngoài
      </Link>
      <PageHeader
        title="Lên đơn nhanh."
        description="Dán bảng đơn từ Excel / Google Sheet (hoặc tin nhắn tự do khi đã bật AI), kiểm tra lại rồi tạo hàng loạt."
      />
      <QuickOrderForm date={toDateInput(date)} catalog={catalog} kocs={kocs} aiReady={aiReady} />
    </>
  );
}
