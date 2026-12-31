import { createHash } from "crypto";
import { fontCss } from "@/lib/fonts/library";

/**
 * Loads the site's three fonts from this server. Only the rules are inline;
 * the browser fetches a font file when text on the page needs it.
 */
export async function SiteFonts({ settings }: { settings: { headingFont: string; bodyFont: string; uiFont: string } }) {
  const css = await fontCss([settings.headingFont, settings.bodyFont, settings.uiFont]);
  if (!css) return null;
  // React puts a <style> with `precedence` in <head>, once per href, so the href must change when the fonts do.
  return (
    <style href={`fonts-${createHash("sha256").update(css).digest("hex").slice(0, 12)}`} precedence="default">
      {css}
    </style>
  );
}
