import { NextResponse } from "next/server";
import { getAdminOrNull } from "@/lib/auth";
import { saveImage } from "@/lib/storage";

/**
 * POST multipart/form-data with field "file" (and optional "alt").
 * Returns the created Media row: { id, url, mime, width, height, alt }.
 * Shared by the article editor, writer photos, logo upload, etc.
 */
export async function POST(req: Request) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  try {
    const media = await saveImage(new Uint8Array(await file.arrayBuffer()), file.name, String(form.get("alt") ?? ""));
    return NextResponse.json(media);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
