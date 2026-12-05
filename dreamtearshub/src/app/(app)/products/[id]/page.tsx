import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatNumber, formatVnd } from "@/lib/format";
import { REVENUE_WHERE } from "@/lib/labels";
import { formatPriceRange, wholesaleOf } from "@/lib/products";
import { SectionTitle, Stat, StatStrip } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteProduct, saveProduct, saveVariants } from "../actions";
import { ProductFields } from "../product-fields";
import { ProductThumb } from "../product-thumb";
import { VariantEditor } from "./variant-editor";

export async function generateMetadata({ params }: PageProps<"/products/[id]">): Promise<Metadata> {
  const id = Number((await params).id);
  const product = Number.isInteger(id) ? await db.product.findUnique({ where: { id }, select: { name: true } }) : null;
  return { title: product?.name ?? "Sản phẩm" };
}

export default async function ProductPage({ params }: PageProps<"/products/[id]">) {
  await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  const [product, categoryRows] = await Promise.all([
    db.product.findUnique({ where: { id }, include: { variants: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } } }),
    db.product.findMany({ where: { category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
  ]);
  if (!product) notFound();

  const sales = await db.orderItem.groupBy({
    by: ["variantId"],
    where: { variantId: { in: product.variants.map((v) => v.id) }, order: REVENUE_WHERE },
    _sum: { quantity: true },
  });
  const soldOf = new Map(sales.map((s) => [s.variantId, s._sum.quantity ?? 0]));
  const sold = sales.reduce((s, x) => s + (x._sum.quantity ?? 0), 0);
  const stock = product.variants.reduce((s, v) => s + v.stock, 0);
  const categories = categoryRows.flatMap((r) => (r.category ? [r.category] : []));

  return (
    <>
      <Link href="/products" className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Sản phẩm
      </Link>

      <header className="mb-10 flex flex-wrap items-start gap-5">
        <ProductThumb src={product.imageUrl} size={88} />
        <div className="min-w-0 flex-1">
          <h1 className="max-w-[860px] text-h3 font-[650]">{product.name}</h1>
          <p className="mt-1.5 text-sm text-muted">
            {[product.category, product.brand, product.status].filter(Boolean).join(" · ") || "Chưa phân loại"}
          </p>
          {product.tiktokId ? <p className="num mt-1 text-xs text-faint">ID TikTok: {product.tiktokId}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <ModalForm title="Sửa sản phẩm" trigger={<><Pencil /> Sửa</>} triggerVariant="outline" action={saveProduct.bind(null, product.id)} width={640}>
            <ProductFields product={product} categories={categories} />
          </ModalForm>
          <ConfirmButton
            action={deleteProduct.bind(null, product.id)}
            message={`Xóa sản phẩm "${product.name}"? Đơn hàng cũ vẫn giữ tên và giá.`}
            size="md"
            label="Xóa sản phẩm"
          >
            <Trash2 />
          </ConfirmButton>
        </div>
      </header>

      <StatStrip>
        <Stat label="Giá TikTok" value={formatPriceRange(product.variants.map((v) => v.price))} />
        <Stat
          label="Giá ngoài (Fanpage)"
          value={product.externalPrice ? formatVnd(product.externalPrice) : "Chưa đặt"}
          noteTone={product.externalPrice ? undefined : "danger"}
        />
        <Stat
          label="Giá sỉ"
          value={formatPriceRange(product.variants.map((v) => wholesaleOf(v, product)))}
          note={product.wholesalePrice ? `Giá chung ${formatVnd(product.wholesalePrice)}` : "Chưa đặt giá sỉ chung"}
          noteTone={product.wholesalePrice ? undefined : "danger"}
        />
        <Stat label="Tồn kho" value={formatNumber(stock)} note={`${product.variants.length} biến thể`} />
        <Stat label="Đã bán qua đơn ngoài" value={formatNumber(sold)} />
      </StatStrip>

      {(() => {
        let gallery: string[] = [];
        if (product.imageUrls) {
          try {
            const parsed = JSON.parse(product.imageUrls);
            if (Array.isArray(parsed)) gallery = parsed.filter((u) => typeof u === "string" && u);
          } catch {}
        }
        if (gallery.length === 0 && product.imageUrl) gallery = [product.imageUrl];
        if (gallery.length === 0 && !product.sizeChartUrl) return null;
        return (
          <section className="mt-10">
            <SectionTitle title={`Ảnh sản phẩm (${gallery.length})${product.sizeChartUrl ? " & Bảng size" : ""}.`} />
            <div className="flex flex-wrap gap-3">
              {gallery.map((url, idx) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative block size-24 overflow-hidden rounded-xl border border-hairline-soft bg-canvas-soft"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`${product.name} - ${idx + 1}`} className="size-full object-cover transition-transform group-hover:scale-105" />
                </a>
              ))}
              {product.sizeChartUrl ? (
                <a
                  href={product.sizeChartUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="group relative block size-24 overflow-hidden rounded-xl border border-hairline-soft bg-canvas-soft"
                  title="Bảng size"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={product.sizeChartUrl} alt="Bảng size" className="size-full object-cover transition-transform group-hover:scale-105" />
                  <span className="absolute inset-x-0 bottom-0 bg-ink/75 py-0.5 text-center text-[10px] font-semibold text-white">Bảng size</span>
                </a>
              ) : null}
            </div>
          </section>
        );
      })()}

      <section className="mt-12">
        <SectionTitle title="Biến thể." />
        <VariantEditor
          key={`${product.wholesalePrice}:${product.variants.map((v) => v.id).join(",")}`}
          action={saveVariants.bind(null, product.id)}
          productWholesale={product.wholesalePrice}
          variants={product.variants.map((v) => ({ ...v, sold: soldOf.get(v.id) ?? 0 }))}
        />
      </section>

      {product.note ? (
        <section className="mt-12">
          <SectionTitle title="Ghi chú." />
          <p className="max-w-[720px] text-sm whitespace-pre-line">{product.note}</p>
        </section>
      ) : null}
    </>
  );
}
