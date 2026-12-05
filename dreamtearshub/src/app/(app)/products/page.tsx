import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatNumber, formatVnd } from "@/lib/format";
import { formatPriceRange, wholesaleOf } from "@/lib/products";
import { PAGE_SIZE, pageParam, param, toQueryString, type SearchParams } from "@/lib/queries";
import { Badge, EmptyState, PageHeader, Pagination, Table, Td, Th } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { FilterForm, FilterSelect } from "@/components/client/filter-form";
import { ImportDialog } from "@/components/client/import-dialog";
import { SelectAllCheckbox } from "@/components/client/bulk-select";
import { importData } from "../import-actions";
import { saveProduct } from "./actions";
import { ProductBulkForm } from "./bulk-actions";
import { ProductFields } from "./product-fields";
import { ProductThumb } from "./product-thumb";

export const metadata: Metadata = { title: "Sản phẩm" };

function productWhere(sp: SearchParams): Prisma.ProductWhereInput {
  const q = param(sp, "q");
  const category = param(sp, "category");
  const status = param(sp, "status");
  const wholesale = param(sp, "wholesale");
  return {
    ...(q
      ? {
          OR: [
            { name: { contains: q } },
            { tiktokId: { contains: q } },
            { variants: { some: { OR: [{ sellerSku: { contains: q } }, { tiktokSkuId: { contains: q } }] } } },
          ],
        }
      : {}),
    ...(category ? { category } : {}),
    ...(status ? { status } : {}),
    ...(wholesale === "missing" ? { wholesalePrice: null, variants: { none: { wholesalePrice: { not: null } } } } : {}),
  };
}

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  await requireUser();
  const sp = await searchParams;
  const page = pageParam(sp);
  const where = productWhere(sp);

  const [products, total, categoryRows, statusRows, missingWholesale] = await Promise.all([
    db.product.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { variants: { select: { price: true, wholesalePrice: true, stock: true } } },
    }),
    db.product.count({ where }),
    db.product.findMany({ where: { category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
    db.product.findMany({ where: { status: { not: null } }, distinct: ["status"], select: { status: true }, orderBy: { status: "asc" } }),
    db.product.count({ where: { wholesalePrice: null, variants: { none: { wholesalePrice: { not: null } } } } }),
  ]);
  const categories = categoryRows.flatMap((r) => (r.category ? [r.category] : []));
  const statuses = statusRows.flatMap((r) => (r.status ? [r.status] : []));
  const qs = toQueryString(sp, { page: undefined });

  return (
    <>
      <PageHeader
        title="Sản phẩm."
        description="Danh mục sản phẩm của shop với giá lẻ, giá sỉ và tồn kho theo từng biến thể. Dùng để lên đơn và chọn sản phẩm cho chiến dịch KOC."
        actions={
          <>
            <ImportDialog
              title="Nhập sản phẩm từ Excel"
              action={importData.bind(null, "products")}
              templateHref="/api/import-template/products"
              note="Hoặc dùng thẳng file TikTok Seller Center: Sản phẩm → Chỉnh sửa hàng loạt → tải “Tất cả thông tin”. Giá sỉ đã nhập trong app được giữ nguyên."
              defaultMode="update"
            />
            <ModalForm title="Thêm sản phẩm" trigger={<><Plus /> Thêm sản phẩm</>} action={saveProduct.bind(null, null)} width={640}>
              <ProductFields categories={categories} withVariant />
            </ModalForm>
          </>
        }
      />

      {missingWholesale > 0 ? (
        <p className="mb-5 rounded-sm bg-warning-soft px-4 py-3 text-sm">
          <span className="font-semibold">{formatNumber(missingWholesale)} sản phẩm chưa có giá sỉ.</span>{" "}
          <Link href="/products?wholesale=missing" className="underline">Xem danh sách</Link>, tích chọn rồi bấm “Sửa giá sỉ” để đặt hàng loạt (VD: 70% giá lẻ).
        </p>
      ) : null}

      <div className="mb-5">
        <FilterForm searchPlaceholder="Tên, SKU, ID TikTok" q={param(sp, "q")}>
          <FilterSelect name="category" label="Danh mục" value={param(sp, "category")} options={categories.map((c) => ({ value: c, label: c }))} />
          <FilterSelect name="status" label="Trạng thái" value={param(sp, "status")} options={statuses.map((s) => ({ value: s, label: s }))} />
          <FilterSelect name="wholesale" label="Giá sỉ" value={param(sp, "wholesale")} options={[{ value: "missing", label: "Chưa có giá sỉ" }]} />
        </FilterForm>
      </div>

      {products.length === 0 ? (
        <EmptyState title={qs ? "Không có sản phẩm khớp bộ lọc." : "Chưa có sản phẩm nào."}>
          Bấm “Nhập Excel” và chọn file tải từ TikTok Seller Center, hoặc “Thêm sản phẩm” để nhập tay.
        </EmptyState>
      ) : (
        <ProductBulkForm categories={categories}>
          <Table>
            <thead>
              <tr>
                <Th className="w-10"><SelectAllCheckbox /></Th>
                <Th>Sản phẩm</Th>
                <Th align="right">Giá TikTok</Th>
                <Th align="right">Giá ngoài</Th>
                <Th align="right">Giá sỉ</Th>
                <Th align="right">Tồn kho</Th>
                <Th>Trạng thái</Th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const stock = p.variants.reduce((s, v) => s + v.stock, 0);
                return (
                  <tr key={p.id} className="group hover:bg-canvas-soft/60">
                    <Td>
                      <input type="checkbox" name="ids" value={p.id} aria-label={`Chọn ${p.name}`} className="size-4 accent-ink" />
                    </Td>
                    <Td>
                      <Link href={`/products/${p.id}`} className="flex items-center gap-3">
                        <ProductThumb src={p.imageUrl} />
                        <span className="min-w-0">
                          <span className="line-clamp-2 max-w-[440px] font-semibold group-hover:underline">{p.name}</span>
                          <span className="block text-xs text-muted">
                            {[p.category, p.variants.length > 1 ? `${p.variants.length} biến thể` : null, p.tiktokId ? "TikTok" : null].filter(Boolean).join(" · ") || "—"}
                          </span>
                        </span>
                      </Link>
                    </Td>
                    <Td align="right" className="whitespace-nowrap">{formatPriceRange(p.variants.map((v) => v.price))}</Td>
                    <Td align="right" className="whitespace-nowrap font-semibold text-ink">
                      {p.externalPrice ? formatVnd(p.externalPrice) : "—"}
                    </Td>
                    <Td align="right" className="whitespace-nowrap font-semibold">
                      {formatPriceRange(p.variants.map((v) => wholesaleOf(v, p)))}
                    </Td>
                    <Td align="right" className={stock === 0 ? "text-danger" : undefined}>{formatNumber(stock)}</Td>
                    <Td className="whitespace-nowrap text-muted">{p.status ?? "—"}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </ProductBulkForm>
      )}
      <div className="mt-3 flex justify-end"><Badge>{formatNumber(total)} sản phẩm</Badge></div>
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/products${toQueryString(sp, { page: p })}`} />
    </>
  );
}
