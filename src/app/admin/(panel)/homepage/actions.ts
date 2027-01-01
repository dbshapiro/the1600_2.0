"use server";
// Server actions for the homepage builder. "use server" turns each exported
// async function into an endpoint the client component can call like a normal
// function. Anyone could call these endpoints directly, so every one checks
// the admin session first and validates its input.

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { articleSummary, inCategory } from "@/lib/queries";
import { revalidateSite } from "@/lib/revalidate";
import { checkLayout, MAX_BLOCKS, sanitizeLayout } from "@/lib/homepage/schema";
import { articleIdsOf, cardsWhere, loadCards, toCard } from "@/lib/homepage/server";
import type { CardArticle, CardMap, HomepageLayoutData } from "@/lib/homepage/types";
import { listSnapshots, type SnapshotSummary } from "./snapshots";

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;

const asJson = (layout: HomepageLayoutData) => layout as unknown as Prisma.InputJsonValue;

const idSchema = z.string().min(1).max(64);
const nameSchema = z.string().trim().min(1, "Name is required").max(120);

function fmtDate(d = new Date()) {
  return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" });
}

export async function saveDraft(layout: unknown): Promise<Ok<{ savedAt: string }> | Fail> {
  await requireAdmin();
  const r = checkLayout(layout);
  if (!r.ok) return r;
  const row = await db.homepageLayout.upsert({
    where: { id: "home" },
    update: { draft: asJson(r.layout) },
    create: { id: "home", draft: asJson(r.layout) },
  });
  return { ok: true, savedAt: row.updatedAt.toISOString() };
}

/**
 * Save the editor's layout as the draft AND make it live. Also records a
 * "Published …" snapshot so there's always a history to roll back to.
 */
export async function publishLayout(
  layout: unknown,
): Promise<Ok<{ publishedAt: string; snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const r = checkLayout(layout);
  if (!r.ok) return r;
  const now = new Date();
  await db.$transaction([
    db.homepageLayout.upsert({
      where: { id: "home" },
      update: { draft: asJson(r.layout), published: asJson(r.layout), publishedAt: now },
      create: { id: "home", draft: asJson(r.layout), published: asJson(r.layout), publishedAt: now },
    }),
    db.homepageSnapshot.create({ data: { name: `Published ${fmtDate(now)}`, layout: asJson(r.layout) } }),
  ]);
  revalidateSite();
  return { ok: true, publishedAt: now.toISOString(), snapshots: await listSnapshots() };
}

/** Throw away unsaved edits: return the stored draft and its card data. */
export async function loadDraft(): Promise<Ok<{ layout: HomepageLayoutData; cards: CardMap }>> {
  await requireAdmin();
  const row = await db.homepageLayout.findUnique({ where: { id: "home" } });
  const layout = sanitizeLayout(row?.draft);
  return { ok: true, layout, cards: await loadCards(articleIdsOf(layout.blocks)) };
}

// null means all of them.
const matchSchema = z.object({ editionId: idSchema.nullable(), categoryId: idSchema.nullable() });

/**
 * Published articles in an edition, a category, or both, newest first (for
 * "Add all articles from…"). More than a page can hold comes back as just the total.
 */
export async function getMatchingArticles(choices: unknown): Promise<Ok<{ total: number; cards: CardArticle[] }> | Fail> {
  await requireAdmin();
  const c = matchSchema.safeParse(choices);
  if (!c.success) return { ok: false, error: "Pick an edition or a category" };
  const { editionId, categoryId } = c.data;
  const where = {
    status: "PUBLISHED",
    ...(editionId && { editionId }),
    ...(categoryId && inCategory(categoryId)),
  } satisfies Prisma.ArticleWhereInput;
  const total = await db.article.count({ where });
  if (total > MAX_BLOCKS) return { ok: true, total, cards: [] };
  const cards = await cardsWhere(where);
  return { ok: true, total: cards.length, cards };
}

/** Search published articles by title/subtitle/writer for the "Add article…" picker. */
export async function searchArticles(query: unknown): Promise<Ok<{ cards: CardArticle[] }> | Fail> {
  await requireAdmin();
  const q = z.string().max(200).safeParse(query ?? "");
  if (!q.success) return { ok: false, error: "Search is too long" };
  const term = q.data.trim();
  const rows = await db.article.findMany({
    where: {
      status: "PUBLISHED",
      ...(term && {
        OR: [
          { title: { contains: term, mode: "insensitive" } },
          { subtitle: { contains: term, mode: "insensitive" } },
          { writers: { some: { writer: { name: { contains: term, mode: "insensitive" } } } } },
        ],
      }),
    },
    ...articleSummary,
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: 40,
  });
  return { ok: true, cards: rows.map(toCard) };
}

export async function createSnapshot(
  name: unknown,
  layout: unknown,
): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const n = nameSchema.safeParse(name);
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  const r = checkLayout(layout);
  if (!r.ok) return r;
  await db.homepageSnapshot.create({ data: { name: n.data, layout: asJson(r.layout) } });
  return { ok: true, snapshots: await listSnapshots() };
}

export async function renameSnapshot(id: unknown, name: unknown): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const i = idSchema.safeParse(id);
  const n = nameSchema.safeParse(name);
  if (!i.success) return { ok: false, error: "Unknown snapshot" };
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  await db.homepageSnapshot.updateMany({ where: { id: i.data }, data: { name: n.data } });
  return { ok: true, snapshots: await listSnapshots() };
}

export async function deleteSnapshot(id: unknown): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const i = idSchema.safeParse(id);
  if (!i.success) return { ok: false, error: "Unknown snapshot" };
  await db.homepageSnapshot.deleteMany({ where: { id: i.data } });
  return { ok: true, snapshots: await listSnapshots() };
}

/** Copy a snapshot into the draft (the live page is untouched until Publish). */
export async function restoreSnapshot(
  id: unknown,
): Promise<Ok<{ layout: HomepageLayoutData; cards: CardMap; savedAt: string }> | Fail> {
  await requireAdmin();
  const i = idSchema.safeParse(id);
  if (!i.success) return { ok: false, error: "Unknown snapshot" };
  const snap = await db.homepageSnapshot.findUnique({ where: { id: i.data } });
  if (!snap) return { ok: false, error: "That snapshot no longer exists" };
  // Snapshots were validated when saved, but re-check in case the format changed since.
  const layout = sanitizeLayout(snap.layout);
  const row = await db.homepageLayout.upsert({
    where: { id: "home" },
    update: { draft: asJson(layout) },
    create: { id: "home", draft: asJson(layout) },
  });
  return { ok: true, layout, cards: await loadCards(articleIdsOf(layout.blocks)), savedAt: row.updatedAt.toISOString() };
}
