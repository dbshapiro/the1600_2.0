import { NextResponse } from "next/server";
import { getAdminOrNull } from "@/lib/auth";
import { pagePreview } from "@/lib/pdf-images/service";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET → JPEG preview of one page at PREVIEW_SCALE (2 px per point), for the
 * region picker. Rendered on demand (no stored copy) and cached by the
 * browser: a stored PDF never changes, so the image for a fileId+page is
 * stable.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ fileId: string; page: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { fileId, page } = await params;
  const n = Number(page);
  if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: "Bad page" }, { status: 400 });
  try {
    const prev = await pagePreview(fileId, n);
    return new NextResponse(Buffer.from(prev.data), {
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "private, max-age=86400",
        "x-preview-width": String(prev.width),
        "x-preview-height": String(prev.height),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
