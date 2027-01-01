import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { passwordLoginOn } from "./google/config";
import { isManager, mayEnter } from "./people";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession, type SessionPayload } from "./session";

/**
 * Who is signed in, or null. The cookie only says who they are; whether they
 * still have access is checked here every time. cache() makes that one check
 * per page, however many places ask.
 */
export const getSession = cache(async () => {
  const payload = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!payload?.userId) return null;
  const via = payload.via ?? "password"; // logins from before Google sign-in don't say
  const user = await db.user.findUnique({ where: { id: payload.userId } });
  if (!user || !(await mayEnter(user, via))) return null;
  return { userId: user.id, email: user.email, name: user.name, manager: isManager(user, via) };
});

/**
 * Call at the top of every admin server action / route handler.
 * Middleware already guards /admin pages, but it only checks that the cookie
 * is genuine, and server actions can be invoked directly.
 */
export async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  return session;
}

/** For API route handlers: returns null instead of redirecting. */
export async function getAdminOrNull() {
  return getSession();
}

export async function startSession(payload: SessionPayload) {
  (await cookies()).set(SESSION_COOKIE, await signSession(payload), sessionCookieOptions);
}

export async function login(email: string, password: string) {
  if (!passwordLoginOn()) return false;
  const user = await db.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user?.passwordHash) return false;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return false;
  await startSession({ userId: user.id, via: "password" });
  return true;
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Only send people to admin pages after signing in (prevents open-redirect tricks). */
export const safeNext = (next: string | null | undefined) => (next && /^\/admin(?:[/?]|$)/.test(next) ? next : "/admin");
