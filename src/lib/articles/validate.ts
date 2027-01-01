/**
 * Pure (database-free) article validation. Kept separate from save.ts so it
 * can be unit-tested and reused on the client if needed.
 *
 * Rules:
 * - `title` is always required (the slug is derived from it).
 * - Every other field marked `required` in FieldDefinition is enforced only
 *   when the article is (or is being) PUBLISHED. Drafts may be incomplete,
 *   which is what imports and works-in-progress need.
 * - Custom field values are coerced to the shape their FieldType expects;
 *   values for keys that aren't defined custom fields are dropped.
 */
import { z } from "zod";
import type { FieldType } from "../../generated/prisma/enums";
import { isDocEmpty } from "../richtext";
import { slugify } from "../slug";
import { isPublicationDay } from "./dates";

/** Minimal shape of a FieldDefinition row needed for validation. */
export type FieldDef = {
  key: string;
  label: string;
  type: FieldType;
  builtIn: boolean;
  required: boolean;
};

const id = z.string().min(1).max(64);
const tiptapDoc = z
  .object({ type: z.literal("doc"), content: z.array(z.any()).optional() })
  .loose()
  .nullable();

/**
 * The payload accepted by saveArticle(). Everything except `title` is optional
 * so callers (editor, importer) can send only what they have. On UPDATE,
 * omitted fields keep their stored value; on CREATE they get defaults.
 */
export const articleInputSchema = z.object({
  /** Omit to create a new article. */
  id: id.optional(),
  title: z.string().trim().min(1, "Title is required").max(500),
  subtitle: z.string().max(1000).optional(),
  /** Blank/omitted → derived from title (on create) or kept (on update). */
  slug: z.string().max(120).optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  /** Publication day, "YYYY-MM-DD". null = none yet: filled in when the article is published. */
  publishedAt: z.string().refine(isPublicationDay, "Use a real date, from 1900 to the end of next year").nullable().optional(),
  /** Show that day next to the byline? */
  showDate: z.boolean().optional(),
  editionId: id.nullable().optional(),
  imageId: id.nullable().optional(),
  imageCaption: z.string().max(5000).optional(),
  imageAttribution: z.string().max(1000).optional(),
  body: tiptapDoc.optional(),
  citations: tiptapDoc.optional(),
  embedHtml: z.string().max(200_000).optional(),
  /** Writer ids in byline order. */
  writerIds: z.array(id).max(50).optional(),
  /** Category ids; index 0 is the primary category. */
  categoryIds: z.array(id).max(50).optional(),
  /** Values for custom fields, keyed by FieldDefinition.key. */
  customValues: z.record(z.string(), z.unknown()).optional(),
});

export type ArticleInput = z.infer<typeof articleInputSchema>;

export type FieldErrors = Record<string, string>;

/** Remove duplicates while keeping first-seen order (byline/category order matters). */
export function dedupe<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/** Normalize a user-typed slug; returns null when blank (meaning "auto"). */
export function normalizeSlug(raw: string | undefined | null): string | null {
  if (!raw || !raw.trim()) return null;
  return slugify(raw);
}

/** Coerce one custom-field value to the shape its type expects. undefined = "no value". */
export function coerceCustomValue(type: FieldType, value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  switch (type) {
    case "TEXT":
    case "LONGTEXT":
    case "URL":
    case "IMAGE": {
      const s = typeof value === "string" ? value : String(value);
      return s.trim() === "" ? undefined : s;
    }
    case "NUMBER": {
      if (value === "") return undefined;
      const n = typeof value === "number" ? value : Number(value);
      return Number.isFinite(n) ? n : undefined;
    }
    case "DATE": {
      const s = String(value).trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
    }
    case "RICHTEXT":
      return typeof value === "object" && !isDocEmpty(value) ? value : undefined;
    default:
      return value;
  }
}

/** Keep only defined custom-field keys, coerced to their types. */
export function cleanCustomValues(defs: FieldDef[], values: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = {};
  for (const d of defs) {
    if (d.builtIn) continue;
    const v = coerceCustomValue(d.type, values[d.key]);
    if (v !== undefined) out[d.key] = v;
  }
  return out;
}

const URL_RE = /^(https?:\/\/|mailto:|\/)/i;

/** Is a built-in field "filled" in the merged (stored + incoming) article state? */
function builtInFilled(key: string, a: MergedArticle): boolean {
  switch (key) {
    case "title":
      return !!a.title.trim();
    case "subtitle":
      return !!a.subtitle.trim();
    case "writers":
      return a.writerIds.length > 0;
    case "categories":
      return a.categoryIds.length > 0;
    case "edition":
      return !!a.editionId;
    case "image":
      return !!a.imageId;
    case "imageCaption":
      return !!a.imageCaption.trim();
    case "imageAttribution":
      return !!a.imageAttribution.trim();
    case "body":
      return !isDocEmpty(a.body);
    case "citations":
      return !isDocEmpty(a.citations);
    case "embedHtml":
      return !!a.embedHtml.trim();
    default:
      return true;
  }
}

/** Article state after applying the input on top of what's stored. */
export type MergedArticle = {
  title: string;
  subtitle: string;
  status: "DRAFT" | "PUBLISHED";
  editionId: string | null;
  imageId: string | null;
  imageCaption: string;
  imageAttribution: string;
  body: unknown;
  citations: unknown;
  embedHtml: string;
  writerIds: string[];
  categoryIds: string[];
  customValues: Record<string, unknown>;
};

/** Returns field-keyed error messages; empty object = valid. */
export function validateMerged(defs: FieldDef[], a: MergedArticle): FieldErrors {
  const errors: FieldErrors = {};
  if (!a.title.trim()) errors.title = "Title is required";
  for (const d of defs) {
    if (d.builtIn) continue;
    const v = a.customValues[d.key];
    if (d.type === "URL" && typeof v === "string" && !URL_RE.test(v)) {
      errors[d.key] = `${d.label} must start with http://, https://, mailto: or /`;
    }
  }
  if (a.status === "PUBLISHED") {
    for (const d of defs) {
      if (!d.required || errors[d.key]) continue;
      const filled = d.builtIn ? builtInFilled(d.key, a) : a.customValues[d.key] !== undefined;
      if (!filled) errors[d.key] = `${d.label} is required to publish`;
    }
  }
  return errors;
}
