"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { FontError } from "@/lib/fonts/download";
import { saveWithFonts } from "@/lib/fonts/library";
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
  await requireAdmin("SITE_EDIT");
  const r = schema.safeParse(input);
  if (!r.success) return { ok: false, error: firstProblem(r.error) };
  const data = r.data;
  let logoUrl: string | null = null;
  if (data.logoId) {
    const media = await db.media.findUnique({ where: { id: data.logoId } });
    if (!media) return { ok: false, error: "The uploaded logo could not be found. Please upload it again." };
    logoUrl = media.url;
  }
  try {
    await saveWithFonts(data, (tx) => tx.siteSettings.upsert({ where: { id: "site" }, update: data, create: { id: "site", ...data } }));
  } catch (e) {
    if (e instanceof FontError) return { ok: false, error: e.message };
    throw e;
  }
  revalidateSite();
  return { ok: true, values: data, logoUrl };
}

/** Reset colors and fonts only; name, tagline, footer and logo are kept. */
export async function resetTheme(): Promise<{ ok: true; theme: ThemeValues }> {
  await requireAdmin("SITE_EDIT");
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
    if (e instanceof FontError) return { ok: false, error: e.message };
    throw e;
  }
}

const themeResult = (id: string, count: number): ThemeResult =>
  count ? { ok: true, id } : { ok: false, error: "That theme was deleted, maybe in another window." };

export async function createTheme(input: { name: string; look: ThemeValues }): Promise<ThemeResult> {
  await requireAdmin("SITE_EDIT");
  const name = themeName.safeParse(input?.name);
  if (!name.success) return { ok: false, error: name.error.issues[0].message };
  const values = look.safeParse(input.look);
  if (!values.success) return { ok: false, error: firstProblem(values.error) };
  return changeThemes(async () => {
    const t = await saveWithFonts(values.data, (tx) => tx.theme.create({ data: { ...values.data, name: name.data, nameKey: themeNameKey(name.data) } }));
    return { ok: true, id: t.id };
  });
}

export async function renameTheme(input: { id: string; name: string }): Promise<ThemeResult> {
  await requireAdmin("SITE_EDIT");
  const name = themeName.safeParse(input?.name);
  if (!name.success) return { ok: false, error: name.error.issues[0].message };
  const themeId = id.parse(input.id);
  return changeThemes(async () => {
    const { count } = await db.theme.updateMany({ where: { id: themeId }, data: { name: name.data, nameKey: themeNameKey(name.data) } });
    return themeResult(themeId, count);
  });
}

/** Give a theme new colors and fonts; its name stays. */
export async function updateTheme(input: { id: string; look: ThemeValues }): Promise<ThemeResult> {
  await requireAdmin("SITE_EDIT");
  const values = look.safeParse(input?.look);
  if (!values.success) return { ok: false, error: firstProblem(values.error) };
  const themeId = id.parse(input.id);
  return changeThemes(async () => {
    const { count } = await saveWithFonts(values.data, (tx) => tx.theme.updateMany({ where: { id: themeId }, data: values.data }));
    return themeResult(themeId, count);
  });
}

export async function deleteTheme(input: { id: string }): Promise<ThemeResult> {
  await requireAdmin("SITE_EDIT");
  const themeId = id.parse(input?.id);
  return changeThemes(async () => {
    await db.theme.deleteMany({ where: { id: themeId } }); // already gone is fine too
    return { ok: true, id: themeId };
  });
}
