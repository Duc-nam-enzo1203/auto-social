"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { failure, isUniqueError, oneOf, optInt, optStr, str, success, type ActionState } from "@/lib/forms";

const ROLES = ["ADMIN", "MARKETING"] as const;
const USERNAME = /^[a-z0-9._-]{3,32}$/;

export async function saveUser(id: number | null, _state: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const name = str(fd, "name");
  const username = str(fd, "username").toLowerCase();
  const password = str(fd, "password");
  const role = oneOf(str(fd, "role"), ROLES, "MARKETING");
  const email = optStr(fd, "email");

  if (!name) return failure("Nhập họ tên.");
  if (!USERNAME.test(username)) return failure("Tên đăng nhập 3–32 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch.");
  if (!id && password.length < 6) return failure("Mật khẩu tối thiểu 6 ký tự.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failure("Email không hợp lệ.");
  if (id === admin.id && role !== "ADMIN") return failure("Không thể tự hạ quyền tài khoản đang đăng nhập.");

  try {
    if (id) {
      await db.user.update({ where: { id }, data: { name, username, email, role } });
    } else {
      await db.user.create({ data: { name, username, email, role, passwordHash: await bcrypt.hash(password, 10) } });
    }
  } catch (error) {
    if (isUniqueError(error)) return failure(`Tên đăng nhập “${username}” đã tồn tại.`);
    throw error;
  }

  revalidatePath("/users");
  return success(id ? "Đã lưu." : "Đã tạo tài khoản.");
}

export async function resetPassword(id: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const password = str(fd, "password");
  if (password.length < 6) return failure("Mật khẩu tối thiểu 6 ký tự.");
  await db.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  return success("Đã đặt lại mật khẩu.");
}

export async function toggleActive(id: number) {
  const admin = await requireAdmin();
  if (id === admin.id) return { error: "Không thể khóa tài khoản đang đăng nhập." };
  const user = await db.user.findUnique({ where: { id }, select: { active: true } });
  if (!user) return;
  await db.user.update({ where: { id }, data: { active: !user.active } });
  revalidatePath("/users");
}

/** Moves customers, orders, issues and KOCs to another account before deleting. */
export async function deleteUser(id: number, _state: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  if (id === admin.id) return failure("Không thể xóa tài khoản đang đăng nhập.");
  const target = optInt(fd, "transferTo") ?? admin.id;
  if (target === id) return failure("Chọn tài khoản nhận dữ liệu khác tài khoản bị xóa.");
  if (!(await db.user.count({ where: { id: target } }))) return failure("Tài khoản nhận dữ liệu không tồn tại.");

  await db.$transaction([
    db.customer.updateMany({ where: { ownerId: id }, data: { ownerId: target } }),
    db.order.updateMany({ where: { ownerId: id }, data: { ownerId: target } }),
    db.orderIssue.updateMany({ where: { ownerId: id }, data: { ownerId: target } }),
    db.koc.updateMany({ where: { ownerId: id }, data: { ownerId: target } }),
    db.user.delete({ where: { id } }),
  ]);

  revalidatePath("/users");
  return success("Đã xóa tài khoản.");
}
