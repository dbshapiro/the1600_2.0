import "server-only";
import { googleCssUrl, isWoff2, parseGoogleCss, type GoogleFace } from "./faces";

/** A problem worth showing to the person adding the font, in plain words. */
export class FontError extends Error {}

/** Typical families are 50–400 KB; a few with many built-in variations are far bigger, and would slow every page. */
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_FAMILY_BYTES = 2 * 1024 * 1024;
export const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const UNREACHABLE = "Couldn’t reach Google Fonts, so nothing was added. The fonts already here still work. Try again later, or on another network.";
const TOO_BIG = (family: string) => `“${family}” is too big (over ${MAX_FAMILY_BYTES / 1024 / 1024} MB) and would slow the site down. Try another font.`;
const HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

/** The only way this app fetches from Google Fonts: https, two hosts, no redirects, with a time and size limit. */
async function fetchGoogle(address: string, maxBytes: number, family: string): Promise<Uint8Array | null> {
  const url = new URL(address);
  if (url.protocol !== "https:" || !HOSTS.includes(url.host)) throw new Error(`Refused to fetch ${url.host}`);
  let res: Response;
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    res = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      // Google only offers WOFF2 (the small, modern format) to browsers it recognises.
      headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" },
    });
    if (res.status === 400 || res.status === 404) return null; // no such font, or none of these styles
    if (!res.ok || !res.body) throw new Error(`Google answered ${res.status}`);
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      size += r.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new FontError(TOO_BIG(family));
      }
      parts.push(r.value);
    }
  } catch (e) {
    if (e instanceof FontError) throw e;
    console.error("Google Fonts:", e);
    throw new FontError(UNREACHABLE);
  }
  return new Uint8Array(Buffer.concat(parts));
}

export type DownloadedFamily = { faces: GoogleFace[]; files: Map<string, Uint8Array>; bytes: number };

/** Download everything the site needs of one family. All of it, or an error: never part of it. */
export async function downloadFamily(family: string): Promise<DownloadedFamily> {
  let faces: GoogleFace[] | null = null;
  for (let attempt = 0; !faces && attempt < 6; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 300));
    const css = await fetchGoogle(googleCssUrl(family), 2 * 1024 * 1024, family);
    if (!css) throw new FontError(`Google Fonts has no font called “${family}”. Check the spelling and capital letters.`);
    faces = parseGoogleCss(new TextDecoder().decode(css), family);
  }
  if (!faces) throw new FontError(`Google sent something unexpected for “${family}”, so nothing was added. Try again.`);
  if (!faces.some((f) => f.subset === "latin")) throw new FontError(`“${family}” has no English letters, so it can’t be used here.`);

  // A variable font is one file that covers several weights, so it's listed more than once.
  const urls = [...new Set(faces.map((f) => f.google))];
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  await Promise.all(
    urls.map(async (url) => {
      const data = await fetchGoogle(url, MAX_FILE_BYTES, family);
      if (!data || !isWoff2(data)) throw new FontError(`Google sent a damaged file for “${family}”, so nothing was added. Try again.`);
      bytes += data.byteLength;
      files.set(url, data);
    }),
  );
  if (bytes > MAX_FAMILY_BYTES) throw new FontError(TOO_BIG(family));
  return { faces, files, bytes };
}
