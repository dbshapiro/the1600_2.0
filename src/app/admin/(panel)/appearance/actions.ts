"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ALL_FONTS } from "@/lib/fonts";
import { revalidateSite } from "@/lib/revalidate";
import { DEFAULT_THEME, HEX_RE, type AppearanceValues, type ThemeValues } from "./theme";

const color = z.string().regex(HEX_RE, "Colors must be 6-digit hex values like #1a2b3c");
// Fonts end up inside a <style> tag and a Google Fonts URL, so only allow the curated list.
const font = z.string().refine((f) => ALL_FONTS.includes(f), "Unknown font");

const schema = z.object({
  siteName: z.string().trim().min(1, "Site name is required").max(100),
  tagline: z.string().trim().max(200),
  footerText: z.string().trim().max(1000),
  logoId: z.string().min(1).max(64).nullable(),
  colorPrimary: color,
  colorAccent: color,
  colorBg: color,
  colorText: color,
  colorMuted: color,
  colorBorder: color,
  headingFont: font,
  bodyFont: font,
  uiFont: font,
});

type Result = { ok: true; values: AppearanceValues; logoUrl: string | null } | { ok: false; error: string };

export async function saveAppearance(input: unknown): Promise<Result> {
  await requireAdmin();
  const r = schema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, error: `${i.path.join(".") || "Input"}: ${i.message}` };
  }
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
