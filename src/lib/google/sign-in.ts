import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { GoogleConfig } from "./config";

/**
 * "Sign in with Google", the standard way (OpenID Connect):
 *   1. we send the browser to Google with a random `state` and `nonce`,
 *   2. Google sends it back with a one-time code,
 *   3. our server trades the code for an "ID token": a note signed by Google
 *      that says who this is.
 * https://developers.google.com/identity/openid-connect/openid-connect
 */
export const callbackUrl = (c: GoogleConfig) => `${c.siteUrl}/api/auth/google/callback`;

export function googleSignInUrl(c: GoogleConfig, state: string, nonce: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: callbackUrl(c),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    prompt: "select_account", // many people are signed in to a personal account as well
    ...(c.domains.length === 1 && { hd: c.domains[0] }), // only tidies Google's list; the real check is in readProfile
  }).toString();
  return url.toString();
}

export type GoogleProfile = { sub: string; email: string; name: string };

/** Who the ID token says this is, or null if it isn't a school account. */
export function readProfile(token: JWTPayload, c: GoogleConfig, nonce: string): GoogleProfile | null {
  if (!token.sub || !nonce || token.nonce !== nonce) return null;
  // `hd` is the Workspace the account belongs to. The email alone isn't enough:
  // anyone can make a personal Google account with an outside address.
  if (typeof token.hd !== "string" || !c.domains.includes(token.hd.toLowerCase())) return null;
  if (token.email_verified !== true || typeof token.email !== "string") return null;
  const email = token.email.toLowerCase();
  return { sub: token.sub, email, name: typeof token.name === "string" && token.name ? token.name : email };
}

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/** Step 3. Null if it isn't a school account; throws if Google refuses or can't be reached. */
export async function finishSignIn(c: GoogleConfig, code: string, nonce: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: callbackUrl(c),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json()) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) throw new Error(`Google refused the sign-in: ${body.error_description ?? body.error ?? res.status}`);
  const { payload } = await jwtVerify(body.id_token, googleKeys, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: c.clientId,
    algorithms: ["RS256"],
  });
  return readProfile(payload, c, nonce);
}
