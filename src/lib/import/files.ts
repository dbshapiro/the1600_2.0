import "server-only";
import { readFile, unlink } from "fs/promises";
import path from "path";
import { del } from "@vercel/blob";

export const PDF_MIME = "application/pdf";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

/** Vercel Blob public URLs look like https://<store>.public.blob.vercel-storage.com/... */
export function isBlobUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

/** Identify PDF / DOCX from the first bytes (a .docx is a ZIP: "PK\x03\x04"). */
export function sniffDocType(buf: Uint8Array, filename: string): typeof PDF_MIME | typeof DOCX_MIME | null {
  if (buf.length > 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return PDF_MIME; // %PDF
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04 && /\.docx$/i.test(filename)) return DOCX_MIME;
  return null;
}

/** Read back a file saved with storeFile (local /uploads path or Vercel Blob URL). */
export async function readStoredFile(url: string): Promise<Uint8Array> {
  if (url.startsWith("/uploads/")) {
    const p = path.join(process.cwd(), "public", path.normalize(url).replace(/^(\.\.[/\\])+/, ""));
    if (!p.startsWith(path.join(process.cwd(), "public", "uploads"))) throw new Error("Bad file path");
    return new Uint8Array(await readFile(p));
  }
  if (!isBlobUrl(url)) throw new Error("Unsupported file location");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download the uploaded file (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Best-effort delete of a stored file. */
export async function deleteStoredFile(url: string) {
  try {
    if (url.startsWith("/uploads/")) {
      const p = path.join(process.cwd(), "public", path.normalize(url));
      if (p.startsWith(path.join(process.cwd(), "public", "uploads"))) await unlink(p);
    } else if (isBlobUrl(url) && process.env.BLOB_READ_WRITE_TOKEN) {
      await del(url);
    }
  } catch {
    // already gone
  }
}
