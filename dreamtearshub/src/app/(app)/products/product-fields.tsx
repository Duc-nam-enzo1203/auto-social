import { Field } from "@/components/ui";

type ProductValues = {
  name: string;
  category: string | null;
  brand: string | null;
  status: string | null;
  imageUrl: string | null;
  wholesalePrice: number | null;
  externalPrice: number | null;
  note: string | null;
  tiktokId: string | null;
};

const nf = new Intl.NumberFormat("vi-VN");

export function ProductFields({ product, categories, withVariant }: { product?: ProductValues; categories: string[]; withVariant?: boolean }) {
  return (
    <>
      <datalist id="product-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <Field label="Tên sản phẩm" required>
        <input name="name" defaultValue={product?.name} required maxLength={255} className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Danh mục">
          <input name="category" defaultValue={product?.category ?? ""} list="product-categories" className="field" />
        </Field>
        <Field label="Thương hiệu">
          <input name="brand" defaultValue={product?.brand ?? ""} className="field" />
        </Field>
        {withVariant ? (
          <>
            <Field label="Giá lẻ (₫)">
              <input name="price" inputMode="numeric" placeholder="VD: 259k" className="field num" />
            </Field>
            <Field label="Giá sỉ (₫)" hint="Áp dụng cho mọi biến thể">
              <input name="wholesalePrice" inputMode="numeric" placeholder="VD: 180k" className="field num" />
            </Field>
            <Field label="SKU người bán">
              <input name="sellerSku" className="field" />
            </Field>
            <Field label="Tồn kho">
              <input name="stock" inputMode="numeric" className="field num" />
            </Field>
            <Field label="Biến thể" hint="Để trống nếu chỉ có 1 loại. Thêm size/màu khác sau khi lưu." className="sm:col-span-2">
              <input name="variantName" placeholder="VD: Đen, XL" className="field" />
            </Field>
          </>
        ) : (
          <Field label="Giá sỉ chung (₫)" hint="Dùng cho biến thể không có giá sỉ riêng">
            <input name="wholesalePrice" defaultValue={product?.wholesalePrice ? nf.format(product.wholesalePrice) : ""} inputMode="numeric" placeholder="VD: 180k" className="field num" />
          </Field>
        )}
        <Field label="Giá ngoài / Fanpage (₫)" hint="Giá báo khách khi tư vấn Fanpage">
          <input name="externalPrice" defaultValue={product?.externalPrice ? nf.format(product.externalPrice) : ""} inputMode="numeric" placeholder="VD: 299k" className="field num" />
        </Field>
        <Field label="Trạng thái">
          <input name="status" defaultValue={product?.status ?? ""} placeholder="Trên kệ, Ngừng bán…" className="field" />
        </Field>
        <Field label="ID sản phẩm TikTok" hint="Để trống nếu chưa đăng TikTok">
          <input name="tiktokId" defaultValue={product?.tiktokId ?? ""} inputMode="numeric" className="field num" />
        </Field>
      </div>
      <Field label="Link ảnh">
        <input name="imageUrl" type="url" defaultValue={product?.imageUrl ?? ""} className="field" />
      </Field>
      <Field label="Ghi chú">
        <textarea name="note" defaultValue={product?.note ?? ""} rows={2} className="field" />
      </Field>
    </>
  );
}
