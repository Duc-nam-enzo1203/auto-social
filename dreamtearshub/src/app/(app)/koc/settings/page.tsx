import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getUpcoming } from "@/lib/occasions";
import { getTaxonomies } from "@/lib/taxonomy-data";
import { PageHeader, SectionTitle } from "@/components/ui";
import { OccasionManager } from "@/components/occasion-manager";
import { UpcomingList } from "@/components/upcoming";
import { TaxonomyManager } from "@/components/client/taxonomy";

export const metadata: Metadata = { title: "Phân loại & ưu đãi KOC" };

export default async function KocSettingsPage() {
  const user = await requireUser();
  const [{ categories, levels }, upcoming] = await Promise.all([getTaxonomies(), getUpcoming(user, 30, "KOC")]);

  return (
    <>
      <PageHeader
        title="Phân loại & ưu đãi KOC."
        description="Tự đặt nhóm phân loại, mức đánh giá của shop, ưu đãi sinh nhật, ngày lễ và ngày sale. App nhắc người phụ trách trước ngày diễn ra, trong app và qua email."
      />

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <OccasionManager audience="KOC" />
        </div>

        <aside className="flex min-w-0 flex-col gap-12">
          <section>
            <SectionTitle title="Phân loại." />
            <p className="-mt-2 mb-4 text-sm text-muted">Lĩnh vực nội dung của KOC: làm đẹp, thời trang…</p>
            <TaxonomyManager kind="category" items={categories} filterHref="/koc?category=" />
          </section>

          <section>
            <SectionTitle title="Đánh giá của shop." />
            <p className="-mt-2 mb-4 text-sm text-muted">Shop tự chấm KOC theo hiệu quả hợp tác. Mũi tên để sắp xếp từ mạnh đến yếu.</p>
            <TaxonomyManager kind="level" items={levels} filterHref="/koc?level=" />
          </section>

          <section>
            <SectionTitle title="30 ngày tới." />
            <UpcomingList items={upcoming} empty="Không có sinh nhật KOC, ngày lễ hay ngày sale nào trong 30 ngày tới." />
          </section>
        </aside>
      </div>
    </>
  );
}
