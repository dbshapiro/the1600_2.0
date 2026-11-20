import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminOrNull } from "@/lib/auth";
import { storeFile } from "@/lib/storage";
import { MAX_IMPORT_BYTES, PDF_MIME, isBlobUrl, sniffDocType } from "@/lib/import/files";
import { createToolUpload } from "@/lib/pdf-images/service";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Upload a PDF for the standalone image tool. Same two ways in as
 * /api/admin/import:
 * - multipart/form-data with field "file" (local dev; Vercel caps request
 *   bodies at 4.5 MB);
 * - JSON { url, filename } for a file the browser already sent straight to
 *   Vercel Blob through /api/blob-upload.
 * Responds { jobId, fileId }.
 */
const jsonBody = z.object({ url: z.string().url(), filename: z.string().min(1).max(300) });

export async function POST(req: Request) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const b = jsonBody.parse(await req.json());
      if (!isBlobUrl(b.url)) return NextResponse.json({ error: "Files must be uploaded to Blob storage first" }, { status: 400 });
      if (!/\.pdf$/i.test(b.filename)) return NextResponse.json({ error: "Only PDF files" }, { status: 400 });
      return NextResponse.json(await createToolUpload(b));
    }
    const form = await req.formData();
    const f = form.get("file");
    if (!(f instanceof File)) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    if (f.size > MAX_IMPORT_BYTES) return NextResponse.json({ error: `${f.name} is larger than 50 MB` }, { status: 400 });
    const data = new Uint8Array(await f.arrayBuffer());
    if (sniffDocType(data, f.name) !== PDF_MIME) return NextResponse.json({ error: `${f.name} isn't a PDF` }, { status: 400 });
    const url = await storeFile(data, f.name, PDF_MIME, "pdf-images/uploads");
    return NextResponse.json(await createToolUpload({ url, filename: f.name }));
  } catch (e) {
    const msg = e instanceof z.ZodError ? "Invalid request" : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
