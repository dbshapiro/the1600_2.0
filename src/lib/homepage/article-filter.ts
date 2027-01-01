import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { inCategory } from "@/lib/queries";

/** Edition filter value for articles that aren't in any edition. */
export const NO_EDITION = "none";

const id = z.string().max(64);

/** What the "Add article…" box can search and filter by. "" means "don't filter by this". */
export const articleFilterSchema = z.object({
  query: z.string().trim().max(200, "Search is too long"),
  editionId: id,
  writerId: id,
  categoryId: id,
});

export type ArticleFilter = z.infer<typeof articleFilterSchema>;

/** The database conditions for a filter: published articles that match every part of it. */
export function articleFilterWhere({ query, editionId, writerId, categoryId }: ArticleFilter): Prisma.ArticleWhereInput {
  const contains = { contains: query, mode: "insensitive" } as const;
  return {
    status: "PUBLISHED",
    ...(editionId && { editionId: editionId === NO_EDITION ? null : editionId }),
    ...(writerId && { writers: { some: { writerId } } }),
    ...(categoryId && inCategory(categoryId)),
    ...(query && {
      OR: [{ title: contains }, { subtitle: contains }, { writers: { some: { writer: { name: contains } } } }],
    }),
  };
}
