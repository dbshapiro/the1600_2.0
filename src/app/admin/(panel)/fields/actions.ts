"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { slugify } from "@/lib/slug";
import { CUSTOM_FIELD_TYPES } from "@/lib/fields";
import { attempt, zodMessage, type ActionResult } from "@/lib/articles/result";
import type { FieldType } from "@/generated/prisma/enums";

const updateSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1, "Label is required").max(100),
  helpText: z.string().max(500),
  required: z.boolean(),
  showOnArticlePage: z.boolean(),
});

export async function updateFieldAction(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  await requireAdmin("SITE_EDIT");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const { id, ...data } = parsed.data;
  return attempt(async () => {
    // Only these four properties are editable — key/type/builtIn never change here.
    await db.fieldDefinition.update({ where: { id }, data });
    revalidateSite();
    return { ok: true, message: "Field saved." };
  });
}

export async function reorderFieldsAction(ids: string[]): Promise<ActionResult> {
  await requireAdmin("SITE_EDIT");
  const parsed = z.array(z.string().min(1)).max(500).safeParse(ids);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  return attempt(async () => {
    await db.$transaction(parsed.data.map((id, i) => db.fieldDefinition.update({ where: { id }, data: { sortOrder: i } })));
    revalidateSite();
    return { ok: true, message: "Order saved." };
  });
}

const customTypes = CUSTOM_FIELD_TYPES.map((t) => t.type) as [FieldType, ...FieldType[]];
const createSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(100),
  type: z.enum(customTypes),
  helpText: z.string().max(500).optional(),
});

export type CreatedField = {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  builtIn: boolean;
  required: boolean;
  showOnArticlePage: boolean;
  helpText: string;
};

export async function createFieldAction(input: z.input<typeof createSchema>): Promise<ActionResult<CreatedField>> {
  await requireAdmin("SITE_EDIT");
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const { label, type, helpText } = parsed.data;
  return attempt(async () => {
    // key: custom_<slug with underscores>, e.g. "Pull quote" → custom_pull_quote
    const root = `custom_${slugify(label).replace(/-/g, "_")}`;
    let key = root;
    for (let i = 2; await db.fieldDefinition.findUnique({ where: { key } }); i++) key = `${root}_${i}`;
    const last = await db.fieldDefinition.aggregate({ _max: { sortOrder: true } });
    const f = await db.fieldDefinition.create({
      data: { key, label, type, helpText: helpText ?? "", builtIn: false, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    });
    revalidateSite();
    const { id, required, showOnArticlePage, builtIn } = f;
    return {
      ok: true,
      message: `Added “${label}” (${key}).`,
      data: { id, key, label, type, builtIn, required, showOnArticlePage, helpText: f.helpText },
    };
  });
}

/**
 * Delete a custom field AND remove its value from every article's
 * customValues, so no orphaned data is left behind (decision documented in
 * the fields page UI). Built-in fields can't be deleted.
 */
export async function deleteFieldAction(id: string): Promise<ActionResult> {
  await requireAdmin("SITE_EDIT");
  if (!z.string().min(1).safeParse(id).success) return { ok: false, message: "Missing id" };
  return attempt(async () => {
    const field = await db.fieldDefinition.findUnique({ where: { id } });
    if (!field) return { ok: false, message: "Field not found." };
    if (field.builtIn) return { ok: false, message: "Built-in fields can't be deleted." };
    const [cleared] = await db.$transaction([
      // jsonb "-" removes a key; jsonb_exists limits the update to rows that have it.
      db.$executeRaw`UPDATE "Article" SET "customValues" = "customValues" - ${field.key} WHERE jsonb_exists("customValues", ${field.key})`,
      db.fieldDefinition.delete({ where: { id } }),
    ]);
    revalidateSite();
    return { ok: true, message: `Deleted “${field.label}” and cleared it from ${cleared} article${cleared === 1 ? "" : "s"}.` };
  });
}
