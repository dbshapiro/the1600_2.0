import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminOrNull } from "@/lib/auth";
import { storeFile } from "@/lib/storage";
import { createImportJob, type NewImportFile } from "@/lib/import/jobs";
import { DOCX_MIME, MAX_IMPORT_BYTES, PDF_MIME, isBlobUrl, sniffDocType } from "@/lib/import/files";

export const runtime = "nodejs";

/**
 * Start an import. Two ways in:
 * - multipart/form-data with the files themselves (local dev; Vercel caps
 *   request bodies at 4.5 MB, so this only works for small files there);
 * - JSON with URLs of files the browser already uploaded straight to Vercel
 *   Blob (see /api/blob-upload).
 * Fields: kind (FULL_EDITION | SINGLE), editionId?, categoryId?.
 * Responds { jobId }. Parsing happens afterwards via /api/admin/import/[jobId]/process.
 */
const jsonBody = z.object({
  kind: z.enum(["FULL_EDITION", "SINGLE"]),
  editionId: z.string().nullish(),
  categoryId: z.string().nullish(),
  files: z.array(z.object({ url: z.string().url(), filename: z.string().min(1).max(300) })).min(1).max(50),
});

export async function POST(req: Request) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const type = req.headers.get("content-type") ?? "";
    let kind: "FULL_EDITION" | "SINGLE";
    let editionId: string | null = null;
    let categoryId: string | null = null;
    const files: NewImportFile[] = [];

    if (type.includes("application/json")) {
      const body = jsonBody.parse(await req.json());
      kind = body.kind;
      editionId = body.editionId || null;
      categoryId = body.categoryId || null;
      for (const f of body.files) {
        if (!isBlobUrl(f.url)) return NextResponse.json({ error: "Files must be uploaded to Blob storage first" }, { status: 400 });
        const mime = /\.pdf$/i.test(f.filename) ? PDF_MIME : /\.docx$/i.test(f.filename) ? DOCX_MIME : null;
        if (!mime) return NextResponse.json({ error: `${f.filename}: only PDF and .docx files can be imported` }, { status: 400 });
        files.push({ url: f.url, filename: f.filename, mime });
      }
    } else {
      const form = await req.formData();
      kind = form.get("kind") === "SINGLE" ? "SINGLE" : "FULL_EDITION";
      editionId = String(form.get("editionId") ?? "") || null;
      categoryId = String(form.get("categoryId") ?? "") || null;
      const uploads = form.getAll("files").filter((f): f is File => f instanceof File);
      if (!uploads.length) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
      for (const f of uploads) {
        if (f.size > MAX_IMPORT_BYTES) return NextResponse.json({ error: `${f.name} is larger than 50 MB` }, { status: 400 });
        const data = new Uint8Array(await f.arrayBuffer());
        const mime = sniffDocType(data, f.name);
        if (!mime) return NextResponse.json({ error: `${f.name}: only PDF and .docx files can be imported` }, { status: 400 });
        const url = await storeFile(data, f.name, mime, "imports");
        files.push({ url, filename: f.name, mime });
      }
    }

    if (kind === "FULL_EDITION") {
      if (files.length !== 1 || files[0].mime !== PDF_MIME)
        return NextResponse.json({ error: "A full edition import takes exactly one PDF" }, { status: 400 });
    }
    const job = await createImportJob({ kind, editionId, categoryId, files });
    return NextResponse.json({ jobId: job.id });
  } catch (e) {
    const msg = e instanceof z.ZodError ? "Invalid request" : (e as Error).message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
