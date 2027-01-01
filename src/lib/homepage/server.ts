import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { articleSummary, getFieldDefinitions, type ArticleSummary } from "../queries";
import { autoArrange, frontPageOrder } from "./arrange";
import { fitByEstimate } from "./fit";
import { ownDesignId, ownerOf, pageKindOf, starterBlocks, type DesignId, type OwnKind, type PageKind } from "./designs";
import { closeGaps } from "./grid";
import { sanitizeLayout } from "./schema";
import type { CardArticle, CardMap, HomepageBlock, HomepageLayoutData } from "./types";
import { getSiteSettings } from "../settings";
import { articlePathFor } from "../urls";

/** Convert a full article row into the small JSON shape a homepage card needs. */
export function toCard(a: ArticleSummary): CardArticle {
  const cat = a.categories[0]?.category;
  return {
    id: a.id,
    slug: a.slug,
    href: articlePathFor(a),
    title: a.title,
    subtitle: a.subtitle,
    image: a.image ? { url: a.image.url, alt: a.image.alt, width: a.image.width, height: a.image.height } : null,
    writers: a.writers.map((w) => ({ name: w.writer.name, slug: w.writer.slug })),
    category: cat ? { name: cat.name, slug: cat.slug } : null,
    edition: a.edition ? { id: a.edition.id, label: a.edition.label } : null,
    publishedAt: a.publishedAt?.toISOString() ?? null,
  };
}

/** Card data for the given article ids — PUBLISHED articles only. */
export async function loadCards(ids: string[]): Promise<CardMap> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return {};
  const rows = await db.article.findMany({
    where: { id: { in: unique }, status: "PUBLISHED" },
    ...articleSummary,
  });
  return Object.fromEntries(rows.map((r) => [r.id, toCard(r)]));
}

export function articleIdsOf(blocks: readonly HomepageBlock[]) {
  return blocks.flatMap((b) => (b.type === "article" ? [b.articleId] : []));
}

export type ResolvedLayout = HomepageLayoutData & { cards: CardMap };

/**
 * Prepare a stored layout for display: drop article blocks whose article is
 * missing or unpublished. If any were dropped, the rest floats up to fill the
 * holes; otherwise blocks stay exactly where the manager put them. A story that
 * has lost its photo since the layout was saved shrinks to about its text.
 */
export async function resolveLayout(json: unknown): Promise<ResolvedLayout> {
  const { blocks, colors } = sanitizeLayout(json);
  const cards = await loadCards(articleIdsOf(blocks));
  const visible = blocks.filter((b) => b.type !== "article" || cards[b.articleId]);
  const placed = visible.length < blocks.length ? closeGaps(visible) : visible;
  return { blocks: fitByEstimate(placed, cards, { onlyLoose: true }), colors, cards };
}

/** Published articles that match, newest first, as cards. */
export async function cardsWhere(where: Prisma.ArticleWhereInput): Promise<CardArticle[]> {
  const rows = await db.article.findMany({
    where: { ...where, status: "PUBLISHED" },
    ...articleSummary,
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(toCard);
}

/** Arrange cards automatically (lead story with an image first). */
export function arrangeCards(cards: CardArticle[], startY = 0): HomepageLayoutData {
  const items = frontPageOrder(cards.map((c) => ({ articleId: c.id, hasImage: !!c.image })));
  return { blocks: autoArrange(items, startY) };
}

/**
 * Automatic front page used when nothing has been published in the builder:
 * the newest edition that has published articles, or failing that the 13
 * most recent published articles. Keeps the site from ever looking empty.
 */
export async function fallbackHomepage(): Promise<ResolvedLayout> {
  const edition = await db.edition.findFirst({
    where: { articles: { some: { status: "PUBLISHED" } } },
    orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
  });
  const cards = edition
    ? await cardsWhere({ editionId: edition.id })
    : (
        await db.article.findMany({
          where: { status: "PUBLISHED" },
          ...articleSummary,
          orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
          take: 13,
        })
      ).map(toCard);
  const layout = arrangeCards(cards);
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  return { blocks: fitByEstimate(layout.blocks, byId), cards: byId };
}

/** What the public homepage shows: the published layout, or the automatic fallback. */
export async function getPublicHomepage(): Promise<ResolvedLayout> {
  const row = await db.homepageLayout.findUnique({ where: { id: "home" } });
  const resolved = await resolveLayout(row?.published);
  // A layout with no live stories (never published, or every story since
  // unpublished) would be a blank front page, so use the automatic one.
  if (!resolved.blocks.some((b) => b.type === "article")) return { ...(await fallbackHomepage()), colors: resolved.colors };
  return resolved;
}

/** A design's saved draft, or its starting point if nobody has saved one. */
export async function getDraft(design: DesignId): Promise<HomepageLayoutData> {
  const row = await db.homepageLayout.findUnique({ where: { id: design } });
  if (row || design === "home") return sanitizeLayout(row?.draft);
  let start = design;
  const owner = ownerOf(design);
  if (owner) {
    // A page's own design starts as what visitors see there now: the shared design, if there is one.
    start = owner.kind === "article" && (await isGame(owner.itemId)) ? "game" : owner.kind;
    const shared = await publishedPage(start as PageKind);
    if (shared) return shared;
  }
  const [settings, fields] = await Promise.all([getSiteSettings(), pageKindOf(start) ? getFieldDefinitions() : []]);
  return {
    blocks: starterBlocks(start, {
      hasTagline: !!settings.tagline,
      fields: fields.filter((f) => f.showOnArticlePage).map((f) => f.key),
    }),
  };
}

async function isGame(articleId: string) {
  const a = await db.article.findUnique({ where: { id: articleId }, select: articleSummary.include });
  return a?.categories[0]?.category.type === "GAMES";
}

/**
 * The published design for a page, or null for the original. One made for just
 * this article or section comes first, then the one all of them share.
 */
export async function publishedPage(kind: PageKind, own?: { kind: OwnKind; itemId: string }): Promise<HomepageLayoutData | null> {
  const ids = [...(own ? [ownDesignId(own.kind, own.itemId)] : []), kind];
  const rows = await db.homepageLayout.findMany({ where: { id: { in: ids }, publishedAt: { not: null } } });
  const row = ids.map((id) => rows.find((r) => r.id === id)).find(Boolean);
  return row ? sanitizeLayout(row.published) : null;
}

/**
 * The published header or footer, or null for the original. An empty design
 * that was published on purpose comes back with no blocks, which shows nothing.
 */
export const publishedDesign = cache(async (design: "header" | "footer"): Promise<HomepageLayoutData | null> => {
  const row = await db.homepageLayout.findUnique({ where: { id: design } });
  return row?.publishedAt ? sanitizeLayout(row.published) : null;
});

/** Get (or create) the homepage's layout row. */
export async function getLayoutRow() {
  const saved = await db.homepageLayout.findUnique({ where: { id: "home" } });
  return saved ?? db.homepageLayout.upsert({ where: { id: "home" }, update: {}, create: { id: "home" } });
}
