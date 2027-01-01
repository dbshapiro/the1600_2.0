/**
 * The rules for fonts, with no database or network, so the browser, the
 * server, the tests and scripts/update-fonts.ts can all use them.
 *
 * A "family" (Lora) is made of many small files: one per style (regular, bold,
 * italic) and per "subset" (a range of letters). The browser reads the
 * unicode-range of each and downloads only the files a page needs.
 */
export type FontFace = {
  style: "normal" | "italic";
  weight: number;
  subset: string;
  /** Which characters the file covers, as CSS writes it: "U+0000-00FF, U+0131" */
  range: string;
  /** Our own copy: /fonts/… (built in), /uploads/… or a Vercel Blob address (added) */
  url: string;
  /** Google's copy of the same file, used only if ours fails to load */
  google: string;
};

// ---------- Checking (these values end up inside <style>, so be strict) ----------

/** Every Google font name fits this. No quotes, brackets or slashes means no way to inject CSS or HTML. */
export const FONT_NAME = /^(?=.{1,60}$)[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;

/** What the site uses fonts for. Each is also the end of a CSS variable's name: --f-heading… */
export const FONT_ROLES = ["heading", "body", "ui"] as const;
export type FontRole = (typeof FONT_ROLES)[number];
const SPARE: Record<FontRole, string> = { heading: "Georgia, serif", body: "Georgia, serif", ui: "system-ui, sans-serif" };
/** A font as CSS, with what to use until it has loaded, or if it can't. */
export const fontStack = (font: string, role: FontRole) => (FONT_NAME.test(font) ? `"${font}", ${SPARE[role]}` : SPARE[role]);

const RANGE = /^U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?(, ?U\+[0-9A-F?]{1,6}(-[0-9A-F]{1,6})?)*$/i;
const GOOGLE_FILE = /^https:\/\/fonts\.gstatic\.com\/s\/[A-Za-z0-9]+\/v\d+\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.woff2$/;
const OUR_FILE = /^(?:\/fonts|\/uploads|https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com)(?:\/[A-Za-z0-9_-]+)+\.woff2$/i;

export function isSafeFace(f: unknown): f is FontFace {
  if (!f || typeof f !== "object") return false;
  const { style, weight, subset, range, url, google } = f as Record<string, unknown>;
  const text = (v: unknown, re: RegExp, max: number) => typeof v === "string" && v.length <= max && re.test(v);
  return (
    (style === "normal" || style === "italic") &&
    Number.isInteger(weight) && (weight as number) >= 100 && (weight as number) <= 900 &&
    text(subset, /^[a-z-]+$/, 30) &&
    text(range, RANGE, 4000) &&
    text(url, OUR_FILE, 500) &&
    text(google, GOOGLE_FILE, 500)
  );
}

/** A real, complete WOFF2 file: starts with "wOF2", and is as long as its own header says. */
export function isWoff2(data: Uint8Array): boolean {
  if (data.byteLength < 48) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint32(0) === 0x774f4632 && view.getUint32(8) === data.byteLength;
}

// ---------- Google's stylesheet ----------

/**
 * vietnamese is small, and holds the accents in names like Nguyễn. Letters
 * outside these ranges show in the reader's own system font.
 */
export const SUBSETS = ["latin", "latin-ext", "vietnamese"];

/** Weights the site's styles use, plus 300 and 500 as stand-ins for families with no 400. */
export function googleCssUrl(family: string) {
  return `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap`;
}

export type GoogleFace = Omit<FontFace, "url">;

/**
 * Pick the files the site needs out of Google's CSS.
 * Null if any of them looks wrong. This does happen: about 1 answer in 20 has
 * temporary addresses ("/l/font?kit=…") in place of permanent ones. Skipping
 * just those would leave a font with, say, no bold, so ask again instead.
 */
export function parseGoogleCss(css: string, family: string): GoogleFace[] | null {
  const faces: GoogleFace[] = [];
  for (const [, subset, body] of css.matchAll(/\/\* ([a-z-]+) \*\/\s*@font-face\s*\{([^}]*)\}/g)) {
    const get = (prop: string) => body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`))?.[1].trim() ?? "";
    if (!SUBSETS.includes(subset) || get("font-family").replace(/['"]/g, "") !== family) continue;
    const face = {
      style: get("font-style") as FontFace["style"],
      weight: Number(get("font-weight")),
      subset,
      range: get("unicode-range"),
      google: get("src").match(/url\(([^)]+)\)/)?.[1] ?? "",
    };
    if (!isSafeFace({ ...face, url: "/fonts/x.woff2" })) return null;
    faces.push(face);
  }
  const upright = new Set(faces.filter((f) => f.style === "normal").map((f) => f.weight));
  const regular = [400, 500, 300].find((w) => upright.has(w));
  // Missing 600, 700 or italic is fine: the browser uses the nearest weight, or slants the regular.
  return faces.filter((f) => f.style === "italic" || f.weight === regular || f.weight >= 600);
}

// ---------- Our stylesheet ----------

/**
 * @font-face rules. A browser tries `src` in order and stops at the first that
 * loads, so Google is contacted only when our own copy fails.
 */
export function facesToCss(family: string, faces: FontFace[]): string {
  if (!FONT_NAME.test(family)) return "";
  return faces
    .filter(isSafeFace)
    .map(
      (f) =>
        `@font-face{font-family:"${family}";font-style:${f.style};font-weight:${f.weight};font-display:swap;` +
        `src:url("${f.url}") format("woff2"),url("${f.google}") format("woff2");unicode-range:${f.range}}`,
    )
    .join("\n");
}

export const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(", ");
