"use server";
// Server actions for the homepage builder. "use server" turns each exported
// async function into an endpoint the client component can call like a normal
// function. Anyone could call these endpoints directly, so every one checks
// the admin session first and validates its input.

import { SCHOOL_TIME_ZONE } from "@/lib/articles/dates";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { inCategory } from "@/lib/queries";
import { revalidateSite } from "@/lib/revalidate";
import { isDesignId, roleForDesign } from "@/lib/homepage/designs";
import { checkLayout, MAX_BLOCKS, sanitizeLayout } from "@/lib/homepage/schema";
import { articleIdsOf, cardsWhere, getDraft, loadCards } from "@/lib/homepage/server";
import type { CardArticle, CardMap, HomepageLayoutData } from "@/lib/homepage/types";
import { listSnapshots, type SnapshotSummary } from "./snapshots";

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;

const asJson = (layout: HomepageLayoutData) => layout as unknown as Prisma.InputJsonValue;

const UNKNOWN: Fail = { ok: false, error: "There’s no such design" };
const GONE: Fail = { ok: false, error: "That snapshot no longer exists" };

const idSchema = z.string().min(1).max(64);
const nameSchema = z.string().trim().min(1, "Name is required").max(120);

function fmtDate(d = new Date()) {
  return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: SCHOOL_TIME_ZONE });
}

export async function saveDraft(design: unknown, layout: unknown): Promise<Ok<{ savedAt: string }> | Fail> {
  await requireAdmin(roleForDesign(design));
  if (!isDesignId(design)) return UNKNOWN;
  const r = checkLayout(layout, design);
  if (!r.ok) return r;
  const row = await db.homepageLayout.upsert({
    where: { id: design },
    update: { draft: asJson(r.layout) },
    create: { id: design, draft: asJson(r.layout) },
  });
  return { ok: true, savedAt: row.updatedAt.toISOString() };
}

/**
 * Save the editor's layout as the draft AND make it live. Also records a
 * "Published …" snapshot so there's always a history to roll back to.
 */
export async function publishLayout(
  design: unknown,
  layout: unknown,
): Promise<Ok<{ publishedAt: string; snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin(roleForDesign(design));
  if (!isDesignId(design)) return UNKNOWN;
  const r = checkLayout(layout, design);
  if (!r.ok) return r;
  const now = new Date();
  await db.$transaction([
    db.homepageLayout.upsert({
      where: { id: design },
      update: { draft: asJson(r.layout), published: asJson(r.layout), publishedAt: now },
      create: { id: design, draft: asJson(r.layout), published: asJson(r.layout), publishedAt: now },
    }),
    db.homepageSnapshot.create({ data: { design, name: `Published ${fmtDate(now)}`, layout: asJson(r.layout) } }),
  ]);
  revalidateSite();
  return { ok: true, publishedAt: now.toISOString(), snapshots: await listSnapshots(design) };
}

/** Throw away unsaved edits: return the stored draft and its card data. */
export async function loadDraft(design: unknown): Promise<Ok<{ layout: HomepageLayoutData; cards: CardMap }> | Fail> {
  await requireAdmin(roleForDesign(design));
  if (!isDesignId(design)) return UNKNOWN;
  const layout = await getDraft(design);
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

export async function createSnapshot(
  design: unknown,
  name: unknown,
  layout: unknown,
): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin(roleForDesign(design));
  if (!isDesignId(design)) return UNKNOWN;
  const n = nameSchema.safeParse(name);
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  const r = checkLayout(layout, design);
  if (!r.ok) return r;
  await db.homepageSnapshot.create({ data: { design, name: n.data, layout: asJson(r.layout) } });
  return { ok: true, snapshots: await listSnapshots(design) };
}

/** The snapshot, once the person asking has been checked against the design it's of. */
async function findSnapshot(id: unknown) {
  const i = idSchema.safeParse(id);
  return i.success ? db.homepageSnapshot.findUnique({ where: { id: i.data } }) : null;
}

export async function renameSnapshot(id: unknown, name: unknown): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const snap = await findSnapshot(id);
  if (!snap || !isDesignId(snap.design)) return GONE;
  await requireAdmin(roleForDesign(snap.design));
  const n = nameSchema.safeParse(name);
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  await db.homepageSnapshot.updateMany({ where: { id: snap.id }, data: { name: n.data } });
  return { ok: true, snapshots: await listSnapshots(snap.design) };
}

export async function deleteSnapshot(id: unknown): Promise<Ok<{ snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin();
  const snap = await findSnapshot(id);
  if (!snap || !isDesignId(snap.design)) return GONE;
  await requireAdmin(roleForDesign(snap.design));
  await db.homepageSnapshot.deleteMany({ where: { id: snap.id } });
  return { ok: true, snapshots: await listSnapshots(snap.design) };
}

/** Copy a snapshot into the draft (the live page is untouched until Publish). */
export async function restoreSnapshot(
  id: unknown,
): Promise<Ok<{ layout: HomepageLayoutData; cards: CardMap; savedAt: string }> | Fail> {
  await requireAdmin();
  const snap = await findSnapshot(id);
  if (!snap || !isDesignId(snap.design)) return GONE;
  const design = snap.design;
  await requireAdmin(roleForDesign(design));
  // Snapshots were validated when saved, but re-check in case the format changed since.
  const layout = sanitizeLayout(snap.layout);
  const row = await db.homepageLayout.upsert({
    where: { id: design },
    update: { draft: asJson(layout) },
    create: { id: design, draft: asJson(layout) },
  });
  return { ok: true, layout, cards: await loadCards(articleIdsOf(layout.blocks)), savedAt: row.updatedAt.toISOString() };
}

/**
 * Give visitors the original header or footer again, and start the draft over
 * from it. The draft is kept as a snapshot first, so nothing is lost.
 */
export async function resetDesign(design: unknown): Promise<Ok<{ layout: HomepageLayoutData; snapshots: SnapshotSummary[] }> | Fail> {
  await requireAdmin(roleForDesign(design));
  if (!isDesignId(design) || design === "home") return UNKNOWN;
  const draft = await getDraft(design);
  await db.$transaction([
    db.homepageSnapshot.create({ data: { design, name: `Before reset ${fmtDate()}`, layout: asJson(draft) } }),
    db.homepageLayout.deleteMany({ where: { id: design } }),
  ]);
  revalidateSite();
  return { ok: true, layout: await getDraft(design), snapshots: await listSnapshots(design) };
}
