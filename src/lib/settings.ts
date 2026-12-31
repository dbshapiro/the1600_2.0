import "server-only";
import { cache } from "react";
import { db } from "./db";
import { themeVars } from "./theme-vars";
import type { ThemeValues } from "./themes";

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

/** The same properties as a stylesheet, for every public page. */
export function themeCss(s: ThemeValues) {
  const rules = Object.entries(themeVars(s)).map(([name, value]) => `${name}:${value};`);
  return `:root{\n${rules.join("\n")}\n}`;
}
