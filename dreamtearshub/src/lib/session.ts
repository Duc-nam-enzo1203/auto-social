import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "mkt_session";
const SESSION_DAYS = 7;

export type SessionPayload = {
  userId: number;
  role: "ADMIN" | "MARKETING";
  /** Fingerprint of the password hash; a password change invalidates older sessions. */
  pv: string;
};

function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set and at least 32 characters long.");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secretKey());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (typeof payload.userId !== "number" || typeof payload.pv !== "string") return null;
    return { userId: payload.userId, role: payload.role === "ADMIN" ? "ADMIN" : "MARKETING", pv: payload.pv };
  } catch {
    return null;
  }
}

export const sessionMaxAge = SESSION_DAYS * 24 * 60 * 60;
