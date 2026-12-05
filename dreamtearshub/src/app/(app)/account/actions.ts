"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, startSession } from "@/lib/auth";
import { failure, optStr, str, success, type ActionState } from "@/lib/forms";

export async function changePassword(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const current = str(fd, "current");
  const next = str(fd, "next");
  const confirm = str(fd, "confirm");

  if (next.length < 6) return failure("Mật khẩu mới tối thiểu 6 ký tự.");
  if (next !== confirm) return failure("Nhập lại mật khẩu mới chưa khớp.");

  const record = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!record || !(await bcrypt.compare(current, record.passwordHash))) return failure("Mật khẩu hiện tại không đúng.");

  const updated = await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 10) } });
  await startSession(updated);
  return success("Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.");
}

export async function updateProfile(_state: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = str(fd, "name");
  const email = optStr(fd, "email");
  if (!name) return failure("Nhập họ tên.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return failure("Email không hợp lệ.");
  await db.user.update({ where: { id: user.id }, data: { name, email } });
  revalidatePath("/", "layout");
  return success("Đã lưu.");
}
