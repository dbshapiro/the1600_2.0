import { sessionCookieOptions } from "@/lib/session";

/** Remembers, between leaving for Google and coming back, what we sent: { state, nonce, next }. */
export const FLOW_COOKIE = "the1600_google";
export const flowCookieOptions = { ...sessionCookieOptions, path: "/api/auth/google", maxAge: 10 * 60 };
export type Flow = { state: string; nonce: string; next: string };
