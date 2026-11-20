import { NextResponse } from "next/server";
import { getAdminOrNull } from "@/lib/auth";
import { processJob } from "@/lib/import/process";
import { aiConfigured } from "@/lib/ai";

export const runtime = "nodejs";
// Vercel stops a function after its time limit; parsing a full edition with
// the AI can take a minute or two. 300 s is the Hobby-plan maximum.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Parse the job's pending files. Works through files until the time budget is
 * used, then returns { remaining } so the review page calls again for the rest.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await params;
  try {
    // An AI call can use up to ~250 s on its own, so with AI on we only
    // start another file in the first 20 s; the client calls again for the rest.
    const result = await processJob(jobId, (await aiConfigured()) ? 20_000 : 150_000);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
