import { createHash } from "crypto";
import { fontCss } from "@/lib/fonts/library";

type Settings = { headingFont: string; bodyFont: string; uiFont: string };
/** The site's three fonts. */
export const SiteFonts = ({ settings: s }: { settings: Settings }) => <Fonts families={[s.headingFont, s.bodyFont, s.uiFont]} />;

/**
 * Loads fonts from this server. Only the rules are inline;
 * the browser fetches a font file when text on the page needs it.
 */
export async function Fonts({ families }: { families: string[] }) {
  const css = families.length ? await fontCss(families) : "";
  if (!css) return null;
  // React puts a <style> with `precedence` in <head>, once per href, so the href must change when the fonts do.
  return (
    <style href={`fonts-${createHash("sha256").update(css).digest("hex").slice(0, 12)}`} precedence="default">
      {css}
    </style>
  );
}
