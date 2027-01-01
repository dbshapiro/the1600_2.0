import { NextResponse, type NextRequest } from "next/server";
import { safeNext, startSession } from "@/lib/auth";
import { googleConfig } from "@/lib/google/config";
import { FLOW_COOKIE, flowCookieOptions, type Flow } from "@/lib/google/flow-cookie";
import { finishSignIn } from "@/lib/google/sign-in";
import { admit } from "@/lib/people";

export const dynamic = "force-dynamic";

function readFlow(text: string | undefined): Partial<Flow> {
  try {
    return JSON.parse(text ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** Google sends people back here after they choose an account. */
export async function GET(req: NextRequest) {
  const c = googleConfig();
  if (!c) return new NextResponse("Google sign-in isn’t set up on this site.", { status: 404 });
  const flow = readFlow(req.cookies.get(FLOW_COOKIE)?.value);
  const next = safeNext(flow.next);
  const go = (path: string) => {
    const res = NextResponse.redirect(`${c.siteUrl}${path}`);
    res.cookies.set(FLOW_COOKIE, "", { ...flowCookieOptions, maxAge: 0 }); // each one works once
    return res;
  };
  const problem = (code: string) => go(`/admin/login?${new URLSearchParams({ error: code, next })}`);

  const q = req.nextUrl.searchParams;
  // `state` proves that this is the answer to a sign-in this browser started.
  if (!flow.state || !flow.nonce || q.get("state") !== flow.state) return problem("expired");
  const code = q.get("code");
  if (!code) return problem(q.get("error") === "access_denied" ? "cancelled" : "google");

  try {
    const profile = await finishSignIn(c, code, flow.nonce);
    if (!profile) return problem("not-school");
    const result = await admit(profile);
    if ("problem" in result) return problem(result.problem);
    await startSession({ userId: result.userId, via: "google" });
    return go(next);
  } catch (e) {
    console.error("Google sign-in failed:", (e as Error).message);
    return problem("google");
  }
}
