/**
 * Word (.docx) reading with mammoth, plus a plain-text "one article" parser
 * used when Gemini isn't available (for .docx and for single-article PDFs
 * that have no obvious headline styling).
 */
import mammoth from "mammoth";
import { emptyParsedArticle, type ParsedArticle } from "./types";
import { looksLikeByline, splitCaption, splitWriters } from "./match";
import { imageSize, sniffImageType } from "@/lib/storage";

export type DocxExtraction = {
  /** Paragraphs in order (plain text). */
  paragraphs: string[];
  /** Paragraphs that Word marked as headings / title (by index). */
  headingIdx: Set<number>;
  images: { data: Uint8Array; mime: "image/png" | "image/jpeg"; width: number; height: number }[];
};

export async function extractDocx(data: Uint8Array): Promise<DocxExtraction> {
  const images: DocxExtraction["images"] = [];
  const buffer = Buffer.from(data);
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const buf = new Uint8Array(await image.readAsArrayBuffer());
        const mime = sniffImageType(buf);
        const size = mime ? imageSize(buf, mime) : null;
        if (mime && size && size.width >= 150 && size.height >= 150) images.push({ data: buf, mime, ...size });
        return { src: "" };
      }),
    },
  );
  const paragraphs: string[] = [];
  const headingIdx = new Set<number>();
  // mammoth emits simple, well-formed HTML: <h1>…</h1><p>…</p><ul><li>…
  const re = /<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const text = decodeEntities(m[2].replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    if (m[1].startsWith("h")) headingIdx.add(paragraphs.length);
    paragraphs.push(text);
  }
  return { paragraphs, headingIdx, images };
}

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
}

const SOURCES_RE = /^(sources|works cited|citations|references|bibliography)\s*:?\s*$/i;
const CAPTION_RE = /^(caption|photo|image)\s*(credit)?\s*:\s*/i;

/**
 * Heuristic single article from paragraphs:
 * title = first paragraph; then short lines before the body are byline/subtitle;
 * a "Works Cited"/"Sources" heading starts the citations.
 */
export function parseSingleArticleText(paragraphs: string[], opts: { headingIdx?: Set<number>; fallbackTitle?: string } = {}): ParsedArticle {
  const paras = paragraphs.map((p) => p.trim()).filter(Boolean);
  const warnings = ["Parsed without AI — check the title, byline and body."];
  if (!paras.length) return emptyParsedArticle({ title: opts.fallbackTitle ?? "Untitled", warnings: [...warnings, "The document had no text."] });

  let i = 0;
  let title = "";
  if (paras[0].length <= 160 && !looksLikeByline(paras[0])) title = paras[i++];
  else title = opts.fallbackTitle ?? "Untitled";

  let subtitle = "";
  const writers: string[] = [];
  let caption = "";
  // Up to 4 short "front matter" lines before the first real paragraph.
  for (let n = 0; n < 4 && i < paras.length; n++) {
    const p = paras[i];
    if (p.length > 160) break;
    if (looksLikeByline(p)) {
      writers.push(...splitWriters(p));
      i++;
    } else if (CAPTION_RE.test(p)) {
      caption = p.replace(CAPTION_RE, "");
      i++;
    } else if (!subtitle && !writers.length && p.length < 140 && !/[.!?]$/.test(p)) {
      subtitle = p;
      i++;
    } else break;
  }

  const body: string[] = [];
  const cites: string[] = [];
  let inCites = false;
  for (; i < paras.length; i++) {
    const p = paras[i];
    if (SOURCES_RE.test(p)) {
      inCites = true;
      continue;
    }
    (inCites ? cites : body).push(p);
  }
  if (!writers.length) warnings.push("No byline found.");
  const cap = caption ? splitCaption(caption) : { caption: "", attribution: "" };
  return emptyParsedArticle({
    title,
    subtitle,
    writers,
    body: body.join("\n\n"),
    citations: cites.join("\n\n"),
    imageCaption: cap.caption,
    imageAttribution: cap.attribution,
    pages: [1],
    warnings,
  });
}
