"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export async function markAllRead() {
  const user = await requireUser();
  await db.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  revalidatePath("/", "layout");
}

export async function clearRead() {
  const user = await requireUser();
  await db.notification.deleteMany({ where: { userId: user.id, read: true } });
  revalidatePath("/", "layout");
}

export async function openNotification(id: number) {
  const user = await requireUser();
  const notification = await db.notification.findFirst({ where: { id, userId: user.id } });
  if (!notification) return;
  if (!notification.read) await db.notification.update({ where: { id }, data: { read: true } });
  revalidatePath("/", "layout");
  const link = notification.link && notification.link.startsWith("/") && !notification.link.startsWith("//") ? notification.link : "/notifications";
  redirect(link);
}

export async function toggleRead(id: number) {
  const user = await requireUser();
  const notification = await db.notification.findFirst({ where: { id, userId: user.id }, select: { read: true } });
  if (!notification) return;
  await db.notification.update({ where: { id }, data: { read: !notification.read } });
  revalidatePath("/", "layout");
}
