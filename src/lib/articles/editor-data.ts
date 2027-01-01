import "server-only";
import type { JSONContent } from "@tiptap/core";
import { db } from "../db";
import { getFieldDefinitions } from "../queries";
import { dayOf } from "./dates";
import { categoryOptions } from "./options";
import type { EditorArticle } from "@/components/admin/ArticleEditor";

/** Everything the article editor needs besides the article itself. */
export async function loadEditorData() {
  const [fields, writers, categories, editions] = await Promise.all([
    getFieldDefinitions(),
    db.writer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } }),
    categoryOptions(),
    db.edition.findMany({
      orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
      select: { id: true, label: true, slug: true, sortOrder: true },
    }),
  ]);
  return {
    fields: fields.map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      builtIn: f.builtIn,
      required: f.required,
      helpText: f.helpText,
    })),
    writers,
    categories,
    editions,
  };
}

export const emptyEditorArticle: EditorArticle = {
  title: "",
  subtitle: "",
  slug: "",
  status: "DRAFT",
  publishedAt: null,
  showDate: false,
  editionId: null,
  image: null,
  imageCaption: "",
  imageAttribution: "",
  body: null,
  citations: null,
  embedHtml: "",
  writerIds: [],
  categoryIds: [],
  customValues: {},
  customImages: {},
};

/** Load one article in the editor's shape, or null if it doesn't exist. */
export async function loadEditorArticle(id: string): Promise<EditorArticle | null> {
  const a = await db.article.findUnique({
    where: { id },
    include: {
      image: true,
      writers: { orderBy: { position: "asc" } },
      categories: { orderBy: { position: "asc" } },
    },
  });
  if (!a) return null;
  const customValues = (a.customValues ?? {}) as Record<string, unknown>;

  // Resolve Media rows for custom IMAGE fields so the editor can preview them.
  const imageFields = await db.fieldDefinition.findMany({ where: { builtIn: false, type: "IMAGE" }, select: { key: true } });
  const mediaIds = imageFields.map((f) => customValues[f.key]).filter((v): v is string => typeof v === "string");
  const media = mediaIds.length ? await db.media.findMany({ where: { id: { in: mediaIds } } }) : [];
  const customImages = Object.fromEntries(
    imageFields.map((f) => {
      const m = media.find((x) => x.id === customValues[f.key]);
      return [f.key, m ? { id: m.id, url: m.url, width: m.width, height: m.height, alt: m.alt } : null];
    }),
  );

  return {
    id: a.id,
    title: a.title,
    subtitle: a.subtitle,
    slug: a.slug,
    status: a.status,
    publishedAt: dayOf(a.publishedAt),
    showDate: a.showDate,
    editionId: a.editionId,
    image: a.image ? { id: a.image.id, url: a.image.url, width: a.image.width, height: a.image.height, alt: a.image.alt } : null,
    imageCaption: a.imageCaption,
    imageAttribution: a.imageAttribution,
    body: (a.body as JSONContent | null) ?? null,
    citations: (a.citations as JSONContent | null) ?? null,
    embedHtml: a.embedHtml,
    writerIds: a.writers.map((w) => w.writerId),
    categoryIds: a.categories.map((c) => c.categoryId),
    customValues,
    customImages,
  };
}
