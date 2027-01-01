// Session token helpers. Kept free of Node-only imports so middleware (which
// runs on the Edge runtime) can verify the cookie too.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "the1600_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // two weeks

// Who they are and how they signed in. What they may do is looked up each time (src/lib/auth.ts).
export type SessionPayload = { userId: string; via?: "google" | "password" };

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to a random string of at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  // "Secure" cookies are only sent over HTTPS. On for real deployments; set
  // COOKIE_SECURE=false when running production mode on plain http://localhost
  // (some browsers, e.g. Safari, would otherwise drop the login cookie).
  secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE !== "false" : process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE_SECONDS,
};
