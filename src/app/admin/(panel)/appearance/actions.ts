"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { DEFAULT_THEME, themeName, themeNameKey, themeShape } from "@/lib/themes";
import type { AppearanceValues, ThemeValues } from "./theme";

const schema = z.object({
  siteName: z.string().trim().min(1, "Site name is required").max(100),
  tagline: z.string().trim().max(200),
  footerText: z.string().trim().max(1000),
  logoId: z.string().min(1).max(64).nullable(),
  ...themeShape,
});

type Result = { ok: true; values: AppearanceValues; logoUrl: string | null } | { ok: false; error: string };

function firstProblem(e: z.ZodError) {
  const i = e.issues[0];
  return `${i.path.join(".") || "Input"}: ${i.message}`;
}

export async function saveAppearance(input: unknown): Promise<Result> {
  await requireAdmin();
  const r = schema.safeParse(input);
  if (!r.success) return { ok: false, error: firstProblem(r.error) };
  const data = r.data;
  let logoUrl: string | null = null;
  if (data.logoId) {
    const media = await db.media.findUnique({ where: { id: data.logoId } });
    if (!media) return { ok: false, error: "The uploaded logo could not be found. Please upload it again." };
    logoUrl = media.url;
  }
  await db.siteSettings.upsert({ where: { id: "site" }, update: data, create: { id: "site", ...data } });
  revalidateSite();
  return { ok: true, values: data, logoUrl };
}

/** Reset colors and fonts only; name, tagline, footer and logo are kept. */
export async function resetTheme(): Promise<{ ok: true; theme: ThemeValues }> {
  await requireAdmin();
  await db.siteSettings.upsert({
    where: { id: "site" },
    update: DEFAULT_THEME,
    create: { id: "site", ...DEFAULT_THEME },
  });
  revalidateSite();
  return { ok: true, theme: DEFAULT_THEME };
}

// ---------- Saved themes ----------
// None of these touch SiteSettings, so the public site never changes here.

type ThemeResult = { ok: true; id: string } | { ok: false; error: string };

const id = z.string().min(1).max(64);
const look = z.object(themeShape);

/** Do one change to the theme list, turning the expected failures into plain messages. */
async function changeThemes(change: () => Promise<ThemeResult>): Promise<ThemeResult> {
  try {
    const r = await change();
    revalidatePath("/admin/appearance"); // sends the page its new list
    return r;
  } catch (e) {
    // The database refuses two themes with the same name, even if two people save at once.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "There's already a theme with that name. Choose another." };
    }
    throw e;
  }
}

async function editTheme(themeId: string, data: Prisma.ThemeUpdateManyMutationInput): Promise<ThemeResult> {
  return changeThemes(async () => {
    const { count } = await db.theme.updateMany({ where: { id: themeId }, data });
    return count ? { ok: true, id: themeId } : { ok: false, error: "That theme was deleted, maybe in another window." };
  });
}

export async function createTheme(input: { name: string; look: ThemeValues }): Promise<ThemeResult> {
  await requireAdmin();
  const name = themeName.safeParse(input?.name);
  if (!name.success) return { ok: false, error: name.error.issues[0].message };
  const values = look.safeParse(input.look);
  if (!values.success) return { ok: false, error: firstProblem(values.error) };
  return changeThemes(async () => {
    const t = await db.theme.create({ data: { ...values.data, name: name.data, nameKey: themeNameKey(name.data) } });
    return { ok: true, id: t.id };
  });
}

export async function renameTheme(input: { id: string; name: string }): Promise<ThemeResult> {
  await requireAdmin();
  const name = themeName.safeParse(input?.name);
  if (!name.success) return { ok: false, error: name.error.issues[0].message };
  return editTheme(id.parse(input.id), { name: name.data, nameKey: themeNameKey(name.data) });
}

/** Give a theme new colors and fonts; its name stays. */
export async function updateTheme(input: { id: string; look: ThemeValues }): Promise<ThemeResult> {
  await requireAdmin();
  const values = look.safeParse(input?.look);
  if (!values.success) return { ok: false, error: firstProblem(values.error) };
  return editTheme(id.parse(input.id), values.data);
}

export async function deleteTheme(input: { id: string }): Promise<ThemeResult> {
  await requireAdmin();
  const themeId = id.parse(input?.id);
  return changeThemes(async () => {
    await db.theme.deleteMany({ where: { id: themeId } }); // already gone is fine too
    return { ok: true, id: themeId };
  });
}
