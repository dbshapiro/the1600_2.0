import "server-only";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { put } from "@vercel/blob";
import { db } from "./db";

/**
 * Store a file and return its public URL.
 * - Production (BLOB_READ_WRITE_TOKEN set): Vercel Blob storage.
 * - Development: written to public/uploads, served by Next.js as /uploads/...
 * Vercel's filesystem is read-only/ephemeral, which is why production needs Blob.
 */
export async function storeFile(
  data: Buffer | Uint8Array,
  filename: string,
  contentType: string,
  folder = "media",
): Promise<string> {
  const ext = path.extname(filename).toLowerCase() || extForMime(contentType);
  const key = `${folder}/${randomUUID()}${ext}`;

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blob = await put(key, Buffer.from(data), { access: "public", contentType });
    return blob.url;
  }

  const dest = path.join(process.cwd(), "public", "uploads", key);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, data);
  return `/uploads/${key}`;
}

function extForMime(mime: string) {
  return (
    {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "application/pdf": ".pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    } as Record<string, string>
  )[mime] ?? "";
}

/**
 * Detect PNG/JPEG from the file's first bytes ("magic numbers") rather than
 * trusting the filename or browser-supplied type, which are easy to fake.
 */
export function sniffImageType(buf: Uint8Array): "image/png" | "image/jpeg" | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return null;
}

/** Read width/height from a PNG or JPEG header without an image library. */
export function imageSize(buf: Uint8Array, mime: string): { width: number; height: number } | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (mime === "image/png" && buf.length >= 24) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = view.getUint16(i + 2);
      // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC) carry the dimensions
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** Validate + store an uploaded image and create its Media row. */
export async function saveImage(data: Uint8Array, filename: string, alt = "") {
  if (data.byteLength > MAX_IMAGE_BYTES) throw new Error("Image is larger than 15 MB");
  const mime = sniffImageType(data);
  if (!mime) throw new Error("Only PNG and JPEG images are accepted");
  const size = imageSize(data, mime);
  const url = await storeFile(data, filename, mime);
  return db.media.create({
    data: { url, mime, width: size?.width, height: size?.height, alt },
  });
}
