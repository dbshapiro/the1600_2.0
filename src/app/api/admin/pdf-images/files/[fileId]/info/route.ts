import { NextResponse } from "next/server";
import { getAdminOrNull } from "@/lib/auth";
import { pdfInfo } from "@/lib/pdf-images/service";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET → { pageCount, pages: [{ page, width, height }] } (sizes in points). */
export async function GET(_req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { fileId } = await params;
  try {
    return NextResponse.json(await pdfInfo(fileId));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
