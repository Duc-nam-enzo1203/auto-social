import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getUpcoming } from "@/lib/occasions";
import { PageHeader, SectionTitle } from "@/components/ui";
import { OccasionManager } from "@/components/occasion-manager";
import { UpcomingList } from "@/components/upcoming";

export const metadata: Metadata = { title: "Ưu đãi & nhắc lịch khách hàng" };

export default async function CustomerSettingsPage() {
  const user = await requireUser();
  const upcoming = await getUpcoming(user, 30, "CUSTOMER");

  return (
    <>
      <PageHeader
        title="Ưu đãi & nhắc lịch khách hàng."
        description="Ưu đãi sinh nhật, ngày lễ và ngày sale cho khách. Người phụ trách nhận thông báo trong app và qua email trước ngày diễn ra."
      />
      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <OccasionManager audience="CUSTOMER" />
        </div>
        <aside className="min-w-0">
          <SectionTitle title="30 ngày tới." />
          <UpcomingList items={upcoming} empty="Không có sinh nhật khách, ngày lễ hay ngày sale nào trong 30 ngày tới." />
        </aside>
      </div>
    </>
  );
}
