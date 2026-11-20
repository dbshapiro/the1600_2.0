import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminOrNull } from "@/lib/auth";
import { captureRegion } from "@/lib/pdf-images/service";

export const runtime = "nodejs";
export const maxDuration = 300;

const num = z.number().finite();
const body = z.object({
  page: z.number().int().min(1).max(2000),
  bbox: z.object({ x: num, y: num, w: num.positive(), h: num.positive() }),
  dpi: z.number().int().min(72).max(600).default(300),
  sourceImageId: z.string().max(100).optional(),
});

/** POST { page, bbox (points), dpi?, sourceImageId? } → render that area and add it as a "region" image. */
export async function POST(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { fileId } = await params;
  try {
    const b = body.parse(await req.json());
    return NextResponse.json(await captureRegion(fileId, b.page, b.bbox, b.dpi, b.sourceImageId));
  } catch (e) {
    const msg = e instanceof z.ZodError ? "Invalid request" : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
