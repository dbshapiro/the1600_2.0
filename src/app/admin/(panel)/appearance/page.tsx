import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { FONT_CHOICES } from "@/lib/fonts";
import { addedFontNames } from "@/lib/fonts/library";
import { getSiteSettings } from "@/lib/settings";
import { AppearanceEditor } from "./AppearanceEditor";

export const metadata = { title: "Appearance" };
export const dynamic = "force-dynamic";

export default async function AppearancePage() {
  await requireAdmin("SITE_EDIT");
  const s = await getSiteSettings();
  const [themes, addedFonts] = await Promise.all([
    db.theme.findMany({ omit: { nameKey: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    addedFontNames(),
  ]);
  return (
    <AppearanceEditor
      initial={{
        siteName: s.siteName,
        tagline: s.tagline,
        footerText: s.footerText,
        logoId: s.logoId,
        colorPrimary: s.colorPrimary,
        colorAccent: s.colorAccent,
        colorBg: s.colorBg,
        colorText: s.colorText,
        colorMuted: s.colorMuted,
        colorBorder: s.colorBorder,
        headingFont: s.headingFont,
        bodyFont: s.bodyFont,
        uiFont: s.uiFont,
      }}
      initialLogo={s.logo ? { id: s.logo.id, url: s.logo.url, width: s.logo.width, height: s.logo.height } : null}
      themes={themes}
      fonts={{ serif: [...FONT_CHOICES.serif], sans: [...FONT_CHOICES.sans], added: addedFonts }}
    />
  );
}
