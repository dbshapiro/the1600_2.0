import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/auth";
import { googleConfig } from "@/lib/google/config";
import { FLOW_COOKIE, flowCookieOptions, type Flow } from "@/lib/google/flow-cookie";
import { googleSignInUrl } from "@/lib/google/sign-in";

export const dynamic = "force-dynamic";

/** The "Sign in with Google" button: remember two random values, then go to Google. */
export async function GET(req: NextRequest) {
  const c = googleConfig();
  if (!c) return new NextResponse("Google sign-in isn’t set up on this site.", { status: 404 });
  const random = () => randomBytes(24).toString("base64url");
  const flow: Flow = { state: random(), nonce: random(), next: safeNext(req.nextUrl.searchParams.get("next")) };
  const res = NextResponse.redirect(googleSignInUrl(c, flow.state, flow.nonce));
  res.cookies.set(FLOW_COOKIE, JSON.stringify(flow), flowCookieOptions);
  return res;
}
