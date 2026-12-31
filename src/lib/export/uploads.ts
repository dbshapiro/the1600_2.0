import "server-only";
import { isBlobUrl } from "@/lib/import/files";

// Kept apart from archive.ts so the Export page can use it without loading the PDF and zip code.

/** Where an uploaded file goes inside an archive; null for addresses that aren't our uploads. */
export function archivePathFor(url: string): string | null {
  let rel: string;
  if (url.startsWith("/uploads/")) rel = url.slice(1).split("?")[0];
  else if (isBlobUrl(url)) rel = "uploads/blob" + new URL(url).pathname;
  else return null;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return null;
  }
  return rel.split("/").some((p) => p === ".." || p === "." || p === "") || rel.includes("\\") ? null : rel;
}

/** Find every uploaded file mentioned anywhere inside a JSON value. */
export function uploadUrlsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    if (archivePathFor(value)) found.add(value);
  } else if (value && typeof value === "object") Object.values(value).forEach((v) => uploadUrlsIn(v, found));
  return found;
}
