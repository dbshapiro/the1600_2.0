"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { SEASONS, editionLabel, editionSlug, editionSortKey } from "@/lib/editions";
import { attempt, zodMessage, type ActionResult } from "@/lib/articles/result";

export type EditionOption = { id: string; label: string; slug: string };

const schema = z.object({
  season: z.enum(SEASONS as [string, ...string[]]),
  year: z.coerce.number().int().min(1900).max(2200),
  /** Optional custom display label; blank → "Winter 2025". */
  label: z.string().trim().max(100).optional(),
});

function derive(season: (typeof SEASONS)[number], year: number, label?: string) {
  return {
    season,
    year,
    slug: editionSlug(season, year),
    sortOrder: editionSortKey(season, year),
    label: label || editionLabel(season, year),
  };
}

export async function createEditionAction(input: z.input<typeof schema>): Promise<ActionResult<EditionOption>> {
  await requireAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const season = parsed.data.season as (typeof SEASONS)[number];
  return attempt(async () => {
    const dup = await db.edition.findUnique({ where: { season_year: { season, year: parsed.data.year } } });
    if (dup) return { ok: false, message: `${dup.label} already exists.` };
    const e = await db.edition.create({ data: derive(season, parsed.data.year, parsed.data.label) });
    revalidateSite();
    return { ok: true, message: `Created ${e.label}.`, data: { id: e.id, label: e.label, slug: e.slug } };
  });
}

export async function updateEditionAction(id: string, input: z.input<typeof schema>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success || !id) return { ok: false, message: parsed.success ? "Missing id" : zodMessage(parsed.error) };
  const season = parsed.data.season as (typeof SEASONS)[number];
  return attempt(async () => {
    const dup = await db.edition.findUnique({ where: { season_year: { season, year: parsed.data.year } } });
    if (dup && dup.id !== id) return { ok: false, message: `${dup.label} already exists.` };
    await db.edition.update({ where: { id }, data: derive(season, parsed.data.year, parsed.data.label) });
    revalidateSite();
    return { ok: true, message: "Edition saved." };
  });
}

export async function deleteEditionAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.string().min(1).safeParse(id).success) return { ok: false, message: "Missing id" };
  return attempt(async () => {
    // Article.editionId is onDelete: SetNull, so articles simply lose their edition.
    await db.edition.delete({ where: { id } });
    revalidateSite();
    return { ok: true, message: "Edition deleted. Its articles now have no edition." };
  });
}
