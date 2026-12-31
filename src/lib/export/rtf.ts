import type { JSONContent } from "@tiptap/core";
import { imageSize, sniffImageType } from "@/lib/storage";
import { byline, statusLine } from "./text";
import type { ArticleRecord, ReadUpload, RenderContext } from "./types";

/**
 * RTF ("rich text format") is plain ASCII with backslash commands: \b is bold,
 * \par ends a paragraph, \fs24 is 12pt (sizes are in half-points), and lengths
 * are in twips (1440 per inch). Word, Pages, Google Docs and TextEdit open it.
 */
const HEADER =
  "{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0" +
  "{\\fonttbl{\\f0\\froman\\fcharset0 Georgia;}{\\f1\\fmodern\\fcharset0 Courier New;}}" +
  "{\\colortbl;\\red102\\green102\\blue102;\\red5\\green99\\blue193;}" +
  "\\paperw12240\\paperh15840\\margl1440\\margr1440\\margt1440\\margb1440\\f0\\fs24\n";
const PAGE_WIDTH = 9360; // 6.5in between the margins
const MAX_IMAGE_HEIGHT = 8640; // 6in

export function rtfEscape(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x5c || c === 0x7b || c === 0x7d) out += "\\" + s[i];
    else if (c === 10) out += "\\line ";
    else if (c === 9) out += "\\tab ";
    else if (c < 32) continue;
    else if (c < 128) out += s[i];
    // \uN takes a signed 16-bit number; "?" is what very old readers show instead.
    else out += `\\u${c > 32767 ? c - 65536 : c}?`;
  }
  return out;
}

const para = (body: string, format = "") => `{\\pard\\sa180${format} ${body}\\par}\n`;

async function picture(url: string, read: ReadUpload): Promise<string> {
  const data = await read(url);
  const mime = data && sniffImageType(data);
  const size = data && mime && imageSize(data, mime);
  if (!data || !mime || !size?.width || !size.height) return para("[Photo missing]");
  const natural = size.width * 15; // 96 pixels per inch
  const w = Math.min(PAGE_WIDTH, natural, (MAX_IMAGE_HEIGHT * size.width) / size.height);
  const h = (w * size.height) / size.width;
  const kind = mime === "image/png" ? "pngblip" : "jpegblip";
  const hex = Buffer.from(data).toString("hex");
  return para(`{\\pict\\${kind}\\picw${size.width}\\pich${size.height}\\picwgoal${Math.round(w)}\\pichgoal${Math.round(h)}\n${hex}}`);
}

function inline(nodes: JSONContent[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "\\line ";
      if (n.type !== "text") return inline(n.content);
      let s = rtfEscape(n.text ?? "");
      for (const m of n.marks ?? []) {
        if (m.type === "bold") s = `{\\b ${s}}`;
        else if (m.type === "italic") s = `{\\i ${s}}`;
        else if (m.type === "underline") s = `{\\ul ${s}}`;
        else if (m.type === "strike") s = `{\\strike ${s}}`;
        else if (m.type === "code") s = `{\\f1 ${s}}`;
        else if (m.type === "link" && m.attrs?.href) {
          const href = rtfEscape(encodeURI(decodeSafe(String(m.attrs.href))).replace(/"/g, "%22"));
          s = `{\\field{\\*\\fldinst{HYPERLINK "${href}"}}{\\fldrslt{\\ul\\cf2 ${s}}}}`;
        }
      }
      return s;
    })
    .join("");
}

const decodeSafe = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

async function blocks(nodes: JSONContent[] = [], read: ReadUpload, left = 0): Promise<string> {
  let out = "";
  const at = left ? `\\li${left}` : "";
  for (const n of nodes) {
    switch (n.type) {
      case "paragraph":
        out += para(inline(n.content), at);
        break;
      case "heading":
        out += para(inline(n.content), `${at}\\sb240\\keepn\\b\\fs${n.attrs?.level === 2 ? 32 : 28}`);
        break;
      case "codeBlock":
        out += para(inline(n.content), `${at}\\f1\\fs20`);
        break;
      case "blockquote":
        out += await blocks(n.content, read, left + 720);
        break;
      case "bulletList":
      case "orderedList":
        for (const [i, li] of (n.content ?? []).entries()) {
          const marker = n.type === "bulletList" ? "\\bullet" : `${Number(n.attrs?.start ?? 1) + i}.`;
          const [first, ...rest] = li.content ?? [];
          // Hanging indent: the marker sits to the left of the wrapped text.
          out += para(`${marker}\\tab ${inline(first?.content)}`, `\\li${left + 720}\\fi-360\\tx${left + 720}\\sa60`);
          out += await blocks(rest, read, left + 720);
        }
        break;
      case "horizontalRule":
        out += para("* * *", "\\qc");
        break;
      case "image":
        out += await picture(String(n.attrs?.src ?? ""), read);
        break;
      default:
        out += n.content ? await blocks(n.content, read, left) : para(inline([n]), at);
    }
  }
  return out;
}

/** One article as a .rtf file (opens in Word, Pages, Google Docs…). */
export async function articleToRtf(a: ArticleRecord, ctx: RenderContext): Promise<string> {
  const show = (key: string) => !ctx.hidden.has(key);
  const small = (s: string) => (s ? para(rtfEscape(s), "\\cf1\\fs20\\sa60") : "");
  let out = HEADER + `{\\info{\\title ${rtfEscape(a.title)}}}\n`;
  if (show("categories")) out += small(a.categories.map((c) => c.name).join(", "));
  out += para(rtfEscape(a.title), "\\b\\fs48\\sa120");
  if (show("subtitle") && a.subtitle) out += para(rtfEscape(a.subtitle), "\\i\\fs30");
  if (show("writers") && a.writers.length) out += para(rtfEscape(byline(a)), "\\b\\sa60");
  out += small([ctx.siteName, a.edition?.label, statusLine(a)].filter(Boolean).join("  |  "));
  out += para("", "\\sa60");
  if (a.image && show("image")) {
    out += await picture(a.image.url, ctx.readUpload);
    out += small([show("imageCaption") && a.imageCaption, show("imageAttribution") && a.imageAttribution].filter(Boolean).join("  "));
  }
  if (show("body")) out += await blocks((a.body.doc as JSONContent)?.content, ctx.readUpload);
  if (show("embedHtml") && a.embedHtml.trim()) out += small("[This page has an interactive game, which can't be shown in a document.]");
  for (const f of a.customFields) {
    if (!show(f.key)) continue;
    if (f.type === "RICHTEXT") out += para(rtfEscape(f.label), "\\b\\keepn") + (await blocks((f.value as JSONContent).content, ctx.readUpload));
    else if (f.type === "IMAGE") {
      const src = f.html.match(/src="([^"]+)"/)?.[1];
      if (src) out += para(rtfEscape(f.label), "\\b\\keepn") + (await picture(src, ctx.readUpload));
    } else if (f.text) out += para(`{\\b ${rtfEscape(f.label)}:} ${rtfEscape(f.text)}`);
  }
  if (show("citations") && a.citations.text) {
    out += para("Citations", "\\sb360\\keepn\\b") + (await blocks((a.citations.doc as JSONContent).content, ctx.readUpload));
  }
  return out + "}";
}
