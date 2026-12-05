"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { failure, isUniqueError, money, optMoney, optStr, str, success, type ActionState } from "@/lib/forms";
import { mostCommon, percentOf } from "@/lib/products";
import type { BulkResult } from "@/components/client/bulk-select";

const BULK_MAX = 500;

function productData(fd: FormData) {
  return {
    name: str(fd, "name").slice(0, 255),
    category: optStr(fd, "category"),
    brand: optStr(fd, "brand"),
    status: optStr(fd, "status"),
    imageUrl: optStr(fd, "imageUrl"),
    wholesalePrice: optMoney(fd, "wholesalePrice"),
    externalPrice: optMoney(fd, "externalPrice"),
    note: optStr(fd, "note"),
    tiktokId: optStr(fd, "tiktokId"),
  };
}

function revalidate(id?: number) {
  revalidatePath("/products");
  if (id) revalidatePath(`/products/${id}`);
}

export async function saveProduct(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const data = productData(fd);
  if (!data.name) return failure("Nhập tên sản phẩm.");
  if (data.tiktokId && !/^\d{6,25}$/.test(data.tiktokId)) return failure("ID sản phẩm TikTok phải là dãy số.");

  let productId = id;
  try {
    if (id) {
      await db.product.update({ where: { id }, data });
    } else {
      const product = await db.product.create({
        data: {
          ...data,
          variants: {
            create: {
              name: str(fd, "variantName"),
              sellerSku: optStr(fd, "sellerSku"),
              price: money(fd, "price"),
              stock: Math.max(0, money(fd, "stock")),
            },
          },
        },
      });
      productId = product.id;
    }
  } catch (error) {
    if (isUniqueError(error)) return failure("ID sản phẩm TikTok này đã thuộc về sản phẩm khác.");
    throw error;
  }

  revalidate(productId ?? undefined);
  if (!id) redirect(`/products/${productId}`);
  return success("Đã lưu sản phẩm.");
}

type VariantInput = { id: number | null; name: string; sellerSku: string | null; price: number; wholesalePrice: number | null; stock: number };

function parseVariants(raw: string): VariantInput[] | null {
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return null;
    const amount = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
    return data.map((v) => ({
      id: Number.isInteger(v.id) ? v.id : null,
      name: String(v.name ?? "").trim().slice(0, 120),
      sellerSku: String(v.sellerSku ?? "").trim().slice(0, 60) || null,
      price: amount(v.price),
      wholesalePrice: v.wholesalePrice === null || v.wholesalePrice === "" ? null : amount(v.wholesalePrice),
      stock: amount(v.stock),
    }));
  } catch {
    return null;
  }
}

export async function saveVariants(productId: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  const variants = parseVariants(str(fd, "variants"));
  if (!variants) return failure("Dữ liệu biến thể không hợp lệ.");
  if (variants.length === 0) return failure("Sản phẩm cần ít nhất một biến thể.");
  const names = variants.map((v) => v.name.toLowerCase());
  if (new Set(names).size !== names.length) return failure("Có hai biến thể trùng tên. Đặt tên khác nhau (VD: Đen, XL).");

  const product = await db.product.findUnique({ where: { id: productId }, select: { wholesalePrice: true, variants: { select: { id: true } } } });
  if (!product) return failure("Sản phẩm không còn tồn tại.");
  const own = new Set(product.variants.map((v) => v.id));
  const keep = new Set(variants.flatMap((v) => (v.id && own.has(v.id) ? [v.id] : [])));

  await db.$transaction([
    db.productVariant.deleteMany({ where: { productId, id: { notIn: [...keep] } } }),
    ...variants.map((v, sortOrder) => {
      const data = {
        name: v.name,
        sellerSku: v.sellerSku,
        price: v.price,
        stock: v.stock,
        wholesalePrice: v.wholesalePrice === product.wholesalePrice ? null : v.wholesalePrice,
        sortOrder,
      };
      return v.id && keep.has(v.id)
        ? db.productVariant.update({ where: { id: v.id }, data })
        : db.productVariant.create({ data: { ...data, productId } });
    }),
  ]);

  revalidate(productId);
  return success("Đã lưu biến thể.");
}

export async function deleteProduct(id: number) {
  await requireUser();
  await db.product.delete({ where: { id } });
  revalidate();
  redirect("/products");
}

function bulkIds(raw: number[]) {
  return [...new Set(raw.filter((n) => Number.isInteger(n) && n > 0))].slice(0, BULK_MAX);
}

export async function bulkDeleteProducts(rawIds: number[]): Promise<BulkResult> {
  await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn sản phẩm nào." };
  const { count } = await db.product.deleteMany({ where: { id: { in: ids } } });
  revalidate();
  return { ok: `Đã xóa ${count} sản phẩm.` };
}

export async function bulkUpdateProducts(rawIds: number[], fd: FormData): Promise<BulkResult> {
  await requireUser();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { error: "Chưa chọn sản phẩm nào." };

  const mode = str(fd, "wholesaleMode");
  const fields = {
    ...(str(fd, "category") ? { category: str(fd, "category") } : {}),
    ...(str(fd, "status") ? { status: str(fd, "status") } : {}),
  };

  if (mode === "amount" || mode === "percent") {
    const value = mode === "amount" ? money(fd, "wholesaleValue") : Number(str(fd, "wholesaleValue").replace(",", "."));
    if (!(value > 0) || (mode === "percent" && value > 100)) {
      return { error: mode === "amount" ? "Nhập giá sỉ lớn hơn 0." : "Nhập phần trăm từ 1 đến 100." };
    }
    const products = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, variants: { select: { id: true, price: true } } } });
    await db.$transaction(
      products.flatMap((p): Prisma.PrismaPromise<unknown>[] => {
        if (mode === "amount") {
          return [
            db.product.update({ where: { id: p.id }, data: { ...fields, wholesalePrice: value } }),
            db.productVariant.updateMany({ where: { productId: p.id }, data: { wholesalePrice: null } }),
          ];
        }
        const prices = p.variants.map((v) => ({ id: v.id, w: percentOf(v.price, value) }));
        const common = mostCommon(prices.map((x) => x.w));
        return [
          db.product.update({ where: { id: p.id }, data: { ...fields, wholesalePrice: common } }),
          ...prices.map((x) => db.productVariant.update({ where: { id: x.id }, data: { wholesalePrice: x.w === common ? null : x.w } })),
        ];
      }),
    );
  } else if (mode === "clear") {
    await db.$transaction([
      db.product.updateMany({ where: { id: { in: ids } }, data: { ...fields, wholesalePrice: null } }),
      db.productVariant.updateMany({ where: { productId: { in: ids } }, data: { wholesalePrice: null } }),
    ]);
  } else if (Object.keys(fields).length) {
    await db.product.updateMany({ where: { id: { in: ids } }, data: fields });
  } else {
    return { error: "Chưa chọn thay đổi nào." };
  }

  revalidate();
  return { ok: `Đã cập nhật ${ids.length} sản phẩm.` };
}
