import { db } from "@/lib/db";
import { variantLabel, wholesaleOf } from "@/lib/products";
import type { SampleOption } from "@/components/client/sample-picker";

/** Products and variants that can be sent as samples, valued at wholesale (retail when no wholesale is set). */
export async function getSampleCatalog(): Promise<SampleOption[]> {
  const products = await db.product.findMany({
    select: {
      id: true,
      name: true,
      wholesalePrice: true,
      variants: { select: { id: true, name: true, sellerSku: true, price: true, wholesalePrice: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    },
    orderBy: { name: "asc" },
  });
  return products.flatMap((p) => {
    const values = p.variants.map((v) => wholesaleOf(v, p) ?? v.price).filter((v) => v > 0);
    const productLevel: SampleOption[] =
      p.variants.length > 1
        ? [{ productId: p.id, variantId: null, label: p.name, hint: `${p.variants.length} biến thể`, value: values.length ? Math.min(...values) : 0 }]
        : [];
    return [
      ...productLevel,
      ...p.variants.map((v) => ({
        productId: p.id,
        variantId: v.id,
        label: variantLabel(p, v),
        hint: v.sellerSku,
        value: wholesaleOf(v, p) ?? v.price,
      })),
    ];
  });
}
