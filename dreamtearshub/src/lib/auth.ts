import { createHash } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { SESSION_COOKIE, sessionMaxAge, signSession, verifySession } from "@/lib/session";

const passwordVersion = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("base64url").slice(0, 16);

export async function startSession(user: { id: number; role: "ADMIN" | "MARKETING"; passwordHash: string }) {
  const token = await signSession({ userId: user.id, role: user.role, pv: passwordVersion(user.passwordHash) });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIE !== "1",
    path: "/",
    maxAge: sessionMaxAge,
  });
}

export type CurrentUser = {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: "ADMIN" | "MARKETING";
};

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, name: true, username: true, email: true, role: true, active: true, passwordHash: true },
  });
  if (!user || !user.active || session.pv !== passwordVersion(user.passwordHash)) return null;

  return { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/");
  return user;
}

export const isAdmin = (user: CurrentUser) => user.role === "ADMIN";

/** Customers, orders and issues are private to their owner unless the viewer is an admin. */
export function ownerScope(user: CurrentUser, ownerFilter?: number) {
  if (isAdmin(user)) return ownerFilter ? { ownerId: ownerFilter } : {};
  return { ownerId: user.id };
}
