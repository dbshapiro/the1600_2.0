import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminOrNull } from "@/lib/auth";
import { extractPage } from "@/lib/pdf-images/service";

export const runtime = "nodejs";
// Decoding + re-encoding a page's photos takes a few seconds for big CMYK
// editions; give it room on Vercel.
export const maxDuration = 300;

const body = z.object({ page: z.number().int().min(1).max(2000) });

/** POST { page } → extract that page's embedded images into ImportFile.images. */
export async function POST(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { fileId } = await params;
  try {
    const { page } = body.parse(await req.json());
    return NextResponse.json(await extractPage(fileId, page));
  } catch (e) {
    const msg = e instanceof z.ZodError ? "Invalid request" : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
