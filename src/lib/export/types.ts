/**
 * Shapes used by Admin → Export & backup. The JSON written into archives is
 * documented for outsiders in docs/ARCHIVE-FORMAT.md; keep the two in step,
 * and raise FORMAT_VERSION if a change would break older readers
 * (src/lib/export/restore.ts and scripts/rebuild_website.py).
 */
export const FORMAT_VERSION = 1;
export const ARCHIVE_FORMAT = "the-1600-archive";
export const ARTICLE_FORMAT = "the-1600-article";

/** What to export. */
export type Scope =
  | { type: "all" }
  | { type: "edition"; id: string }
  | { type: "category"; id: string }
  | { type: "articles"; ids: string[] };

/** Formats made for people to read. JSON is separate: it's the master copy. */
export const READABLE_FORMATS = ["pdf", "rtf", "txt"] as const;
export type ReadableFormat = (typeof READABLE_FORMATS)[number];

export type RichText = { html: string; text: string; doc: unknown };

export type ArticleRecord = {
  id: string;
  slug: string;
  path: string;
  status: "DRAFT" | "PUBLISHED";
  title: string;
  subtitle: string;
  publishedAt: string | null;
  /** Is the date shown to readers? Missing (so hidden) in older exports. */
  showDate?: boolean;
  createdAt: string;
  updatedAt: string;
  edition: { id: string; slug: string; label: string } | null;
  categories: { id: string; slug: string; name: string; type: string }[];
  writers: { id: string; slug: string; name: string }[];
  image: { id: string; url: string; file: string | null } | null;
  imageCaption: string;
  imageAttribution: string;
  body: RichText;
  citations: RichText;
  embedHtml: string;
  customFields: { key: string; label: string; type: string; value: unknown; html: string; text: string }[];
};

/** Reads an uploaded file by its web address; null if it's missing. */
export type ReadUpload = (url: string) => Promise<Uint8Array | null>;

/** Everything a readable format needs besides the article itself. */
export type RenderContext = {
  siteName: string;
  /** Field keys the manager hides on the public article page. Kept in JSON, left out of readable formats. */
  hidden: Set<string>;
  readUpload: ReadUpload;
};

/** A copy of an object minus one property. */
export function without<T extends object, K extends keyof T>(obj: T, key: K): Omit<T, K> {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}
