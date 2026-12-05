"use server";

import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { failure, str, type ActionState } from "@/lib/forms";
import { startSession } from "@/lib/auth";
import { hit, isLimited, reset, retryAfterMinutes } from "@/lib/rate-limit";
import { SESSION_COOKIE } from "@/lib/session";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 20;
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

function safeNext(next: string) {
  return /^\/(?![/\\])[^\\]*$/.test(next) ? next : "/";
}

export async function login(_state: ActionState, formData: FormData): Promise<ActionState> {
  const username = str(formData, "username").toLowerCase().slice(0, 64);
  const password = str(formData, "password").slice(0, 200);
  const next = str(formData, "next");

  if (!username || !password) return failure("Nhập tên đăng nhập và mật khẩu.");

  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const ipKey = `ip:${ip}`;
  const accountKey = `acc:${username}`;
  if (isLimited(ipKey, MAX_PER_IP) || isLimited(accountKey, MAX_PER_ACCOUNT)) {
    const minutes = Math.max(retryAfterMinutes(ipKey), retryAfterMinutes(accountKey));
    return failure(`Đăng nhập sai quá nhiều lần. Thử lại sau ${minutes} phút.`);
  }

  const user = await db.user.findUnique({ where: { username } });
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) {
    hit(ipKey, WINDOW_MS);
    hit(accountKey, WINDOW_MS);
    return failure("Sai tên đăng nhập hoặc mật khẩu.");
  }
  if (!user.active) return failure("Tài khoản đã bị khóa. Liên hệ admin để mở lại.");

  reset(accountKey);
  await startSession(user);
  redirect(safeNext(next));
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
