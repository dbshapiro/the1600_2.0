import "server-only";
import { cache } from "react";
import { db } from "./db";

/**
 * Site settings are a single row. `cache` dedupes calls within one request,
 * so the layout and pages can all call this without extra queries.
 */
export const getSiteSettings = cache(async () => {
  const saved = await db.siteSettings.findUnique({ where: { id: "site" }, include: { logo: true } });
  if (saved) return saved;
  // Only a brand-new site gets here. Every page needs this row, so don't write to the database each time.
  return db.siteSettings.upsert({ where: { id: "site" }, update: {}, create: { id: "site" }, include: { logo: true } });
});

export type SiteSettingsWithLogo = Awaited<ReturnType<typeof getSiteSettings>>;

type ThemeInput = Pick<
  SiteSettingsWithLogo,
  | "colorPrimary"
  | "colorAccent"
  | "colorBg"
  | "colorText"
  | "colorMuted"
  | "colorBorder"
  | "headingFont"
  | "bodyFont"
  | "uiFont"
>;

/** CSS custom properties the public site's styles read from (see globals.css). */
export function themeCss(s: ThemeInput) {
  const font = (f: string, fallback: string) => `"${f.replace(/"/g, "")}", ${fallback}`;
  return `:root{
--c-primary:${safeColor(s.colorPrimary)};
--c-accent:${safeColor(s.colorAccent)};
--c-bg:${safeColor(s.colorBg)};
--c-text:${safeColor(s.colorText)};
--c-muted:${safeColor(s.colorMuted)};
--c-border:${safeColor(s.colorBorder)};
--f-heading:${font(s.headingFont, "Georgia, serif")};
--f-body:${font(s.bodyFont, "Georgia, serif")};
--f-ui:${font(s.uiFont, "system-ui, sans-serif")};
}`;
}

/** Only allow hex colors into the inline <style>, so settings can't inject CSS. */
function safeColor(c: string) {
  return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : "#000000";
}

/** Google Fonts stylesheet URL for the chosen fonts. */
export function googleFontsUrl(fonts: string[]) {
  const families = [...new Set(fonts.filter(Boolean))]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:ital,wght@0,400;0,600;0,700;1,400`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}
