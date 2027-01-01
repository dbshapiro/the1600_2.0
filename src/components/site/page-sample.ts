import "server-only";
import { db } from "@/lib/db";
import { ownerOf, pageKindOf, type DesignId, type PageKind } from "@/lib/homepage/designs";
import type { WordingInfo } from "@/lib/homepage/wording";
import { articleInclude } from "@/lib/queries";
import type { PageParts } from "./PageBlockContent";
import { getCategory } from "./page-data";
import { articleParts, editionParts, notFoundParts, sectionParts, writerParts } from "./page-parts";
import { editionTitle } from "./articles";

/** `name` is null when the site has nothing of that kind to show yet. */
export type PageSample = {
  kind: PageKind;
  name: string | null;
  parts: PageParts;
  /** For one section's own page: its name and description, which that page can word differently. */
  words?: WordingInfo["words"];
};

const newest = { publishedAt: "desc" } as const;
const game = { categories: { some: { position: 0, category: { type: "GAMES" as const } } } };

/**
 * Something real to fill a page design with, for the site editor and its
 * previews: the article or section the design is for, or else a good example
 * of the kind. Null if the design isn't a page, or what it was for is gone.
 */
export async function pageSample(design: DesignId): Promise<PageSample | null> {
  const kind = pageKindOf(design);
  const itemId = ownerOf(design)?.itemId;
  switch (kind) {
    case "article":
    case "game": {
      // A photo makes a better example, so an article with one is the first choice.
      const where = { status: "PUBLISHED" as const, ...(kind === "game" ? game : { NOT: game }) };
      const a = itemId
        ? await db.article.findUnique({ where: { id: itemId }, include: articleInclude })
        : ((await db.article.findFirst({ where: { ...where, imageId: { not: null } }, orderBy: newest, include: articleInclude })) ??
          (await db.article.findFirst({ where, orderBy: newest, include: articleInclude })));
      if (a) return { kind, name: a.title || "Untitled", parts: await articleParts(a) };
      break;
    }
    case "section": {
      const c = itemId
        ? await db.category.findUnique({ where: { id: itemId } })
        : await db.category.findFirst({ where: { type: { not: "GAMES" } }, orderBy: [{ articles: { _count: "desc" } }, { sortOrder: "asc" }] });
      const section = c && (await getCategory(c.slug));
      if (section) return { kind, name: section.name, parts: await sectionParts(section, 1), ...(itemId && { words: { pageTitle: section.name, pageSummary: section.description } }) };
      break;
    }
    case "edition": {
      const e = await db.edition.findFirst({
        where: { articles: { some: { status: "PUBLISHED" } } },
        orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
      });
      if (e) return { kind, name: editionTitle(e.label), parts: await editionParts(e) };
      break;
    }
    case "writer": {
      const most = { articles: { _count: "desc" } } as const;
      const w =
        (await db.writer.findFirst({ where: { photoId: { not: null } }, orderBy: most, include: { photo: true } })) ??
        (await db.writer.findFirst({ orderBy: most, include: { photo: true } }));
      if (w) return { kind, name: w.name, parts: await writerParts(w, 1) };
      break;
    }
    case "notFound":
      return { kind, name: null, parts: notFoundParts() };
    default:
      return null;
  }
  return itemId ? null : { kind, name: null, parts: {} };
}
