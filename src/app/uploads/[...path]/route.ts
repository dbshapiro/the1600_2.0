import { readFile, stat } from "fs/promises";
import path from "path";
import { localPathForUrl } from "@/lib/storage";

/**
 * Serves uploaded files (photos, logos, import PDFs, page previews) from
 * UPLOAD_DIR. Needed because in production Next.js only serves files that
 * were in public/ when the site was built, and uploads arrive later.
 * File names are random UUIDs, so they're safe to cache forever.
 */
const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path;
  const file = localPathForUrl(`/uploads/${parts.map(encodeURIComponent).join("/")}`);
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const info = await stat(file);
    if (!info.isFile()) return new Response("Not found", { status: 404 });
    const body = await readFile(file);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": String(info.size),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
