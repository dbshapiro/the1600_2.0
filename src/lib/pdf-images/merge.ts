/**
 * Pure bookkeeping for ImportFile.images: folding one page's extraction into
 * the stored list, and editing Tiptap article bodies. No I/O, so it's tested
 * directly.
 */
import type { JSONContent } from "@tiptap/core";
import { isToolEntry, type BBox, type PdfImageEntry, type Placement } from "./types";

export type FoundImage = {
  hash: string;
  url: string;
  width: number;
  height: number;
  mime: "image/jpeg" | "image/png";
  bytes: number;
  small: boolean;
  cropped: boolean;
  placements: Placement[];
};

export const embeddedId = (hash: string) => `emb_${hash.slice(0, 16)}`;

const area = (b: BBox) => b.w * b.h;
const isCropped = (p: Placement) => area(p.visibleBbox) < area(p.bbox) * 0.97;

function byPosition(a: { page: number; bbox?: BBox }, b: { page: number; bbox?: BBox }) {
  return a.page - b.page || (a.bbox?.y ?? 0) - (b.bbox?.y ?? 0) || (a.bbox?.x ?? 0) - (b.bbox?.x ?? 0);
}

/**
 * Replace this tool's embedded-image placements on `page` with what was just
 * found there. Entries are keyed by pixel hash, so re-running is idempotent:
 * an image that's still there keeps its id, URL and "sent to" history.
 * Regions, and entries this tool didn't write, are left untouched.
 * Returns the new list plus URLs of entries that disappeared (to delete).
 */
export function mergeEmbeddedPage(
  current: unknown[],
  page: number,
  found: FoundImage[],
  now = new Date().toISOString(),
): { images: unknown[]; removedUrls: string[] } {
  const others: unknown[] = [];
  const mine: PdfImageEntry[] = [];
  for (const e of current) (isToolEntry(e) ? mine : others).push(isToolEntry(e) ? { ...e } : e);

  const byHash = new Map<string, PdfImageEntry>();
  for (const e of mine) {
    if (e.kind !== "embedded") continue;
    e.placements = (e.placements ?? []).filter((p) => p.page !== page);
    byHash.set(e.sourceHash, e);
  }

  for (const f of found) {
    const existing = byHash.get(f.hash);
    if (existing) {
      existing.placements = [...(existing.placements ?? []), ...f.placements];
      continue;
    }
    const entry: PdfImageEntry = {
      id: embeddedId(f.hash),
      kind: "embedded",
      page: f.placements[0]?.page ?? page,
      url: f.url,
      width: f.width,
      height: f.height,
      bbox: f.placements[0]?.bbox,
      sourceHash: f.hash,
      mime: f.mime,
      bytes: f.bytes,
      small: f.small,
      placements: f.placements,
      cropped: f.cropped,
      createdAt: now,
    };
    mine.push(entry);
    byHash.set(f.hash, entry);
  }

  const removedUrls: string[] = [];
  const kept = mine.filter((e) => {
    if (e.kind !== "embedded") return true;
    if (e.placements?.length) return true;
    removedUrls.push(e.url);
    return false;
  });
  for (const e of kept) {
    if (e.kind !== "embedded" || !e.placements?.length) continue;
    e.placements.sort(byPosition);
    e.page = e.placements[0].page;
    e.bbox = e.placements[0].bbox;
    e.cropped = e.placements.some(isCropped);
  }
  kept.sort(byPosition);
  return { images: [...others, ...kept], removedUrls };
}

// ---------- Tiptap bodies ----------

export function imageNode(src: string, alt = ""): JSONContent {
  return { type: "image", attrs: { src, alt, title: null } };
}

/** Append image nodes after the existing content (an empty/missing body becomes a new doc). */
export function appendImages(body: unknown, srcs: string[]): JSONContent {
  const doc: JSONContent =
    body && typeof body === "object" && (body as JSONContent).type === "doc" ? structuredClone(body as JSONContent) : { type: "doc", content: [] };
  const content = (doc.content ?? []).filter(
    // drop a lone empty paragraph (an "empty" editor doc) so images don't follow a blank line
    (n, i, all) => !(all.length === 1 && n.type === "paragraph" && !n.content?.length),
  );
  doc.content = [...content, ...srcs.map((s) => imageNode(s))];
  return doc;
}

/** Remove every image node whose src is `src`, anywhere in the doc. */
export function removeImagesBySrc(body: unknown, src: string): { doc: JSONContent | null; removed: number } {
  if (!body || typeof body !== "object") return { doc: null, removed: 0 };
  let removed = 0;
  const walk = (n: JSONContent): JSONContent => {
    if (!n.content) return n;
    const content = n.content
      .filter((c) => {
        const hit = c.type === "image" && c.attrs?.src === src;
        if (hit) removed++;
        return !hit;
      })
      .map(walk);
    return { ...n, content };
  };
  const doc = walk(body as JSONContent);
  if (doc.type === "doc" && !doc.content?.length) doc.content = [{ type: "paragraph" }];
  return { doc, removed };
}

export function bodyHasImage(body: unknown, src: string): boolean {
  let hit = false;
  const walk = (n: JSONContent) => {
    if (hit) return;
    if (n.type === "image" && n.attrs?.src === src) hit = true;
    n.content?.forEach(walk);
  };
  if (body && typeof body === "object") walk(body as JSONContent);
  return hit;
}
