import "server-only";
import { imageSize, sniffImageType } from "@/lib/storage";
import { byline, escapeHtml as esc, statusLine } from "./text";
import type { ArticleRecord, ReadUpload, RenderContext } from "./types";

/**
 * PDFs are made by laying out a simple HTML page with mupdf, the library the
 * importer already uses to read PDFs. It brings its own fonts, so accents and
 * other alphabets work and nothing depends on what the server has installed.
 */
const PAGE = { width: 612, height: 792 }; // US Letter, in points (72 per inch)
const MARGIN = 60;
const CSS = `
  @page { margin: ${MARGIN}pt }
  body { font-family: serif; font-size: 11pt; line-height: 1.5 }
  h1 { font-size: 25pt; line-height: 1.15; margin: 4pt 0 8pt }
  h2 { font-size: 15pt } h3, h4 { font-size: 12.5pt }
  .kicker, .meta, .caption { font-family: sans-serif; font-size: 8.5pt; color: #666666; margin: 0 0 4pt }
  .kicker { color: #8b1a1a }
  .subtitle { font-size: 14pt; font-style: italic; color: #444444; margin: 0 0 8pt }
  .byline { font-weight: bold; margin: 0 0 2pt }
  .photo { margin: 14pt 0 4pt } .rule { border-top: 1pt solid #cccccc; margin-top: 18pt; padding-top: 8pt }
  blockquote { margin-left: 22pt; font-style: italic }
  a { color: #0563c1 }
`;

async function img(url: string, read: ReadUpload): Promise<string> {
  const data = await read(url);
  const mime = data && sniffImageType(data);
  const size = data && mime && imageSize(data, mime);
  if (!data || !mime || !size?.width || !size.height) return "<i>[Photo missing]</i>";
  const maxW = PAGE.width - 2 * MARGIN;
  const w = Math.min(maxW, size.width * 0.75, (400 * size.width) / size.height);
  return `<img style="width:${w.toFixed(1)}pt;height:${((w * size.height) / size.width).toFixed(1)}pt" src="data:${mime};base64,${Buffer.from(data).toString("base64")}">`;
}

/** Swap each <img src="web address"> for one with the photo's data inside it. */
async function withImages(html: string, read: ReadUpload): Promise<string> {
  let out = "";
  let last = 0;
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc="([^"]*)"[^>]*>/g)) {
    out += html.slice(last, m.index) + (await img(m[1].replaceAll("&amp;", "&"), read));
    last = m.index + m[0].length;
  }
  return out + html.slice(last);
}

async function articleHtml(a: ArticleRecord, ctx: RenderContext): Promise<string> {
  const show = (key: string) => !ctx.hidden.has(key);
  const p = (cls: string, s: string | false) => (s ? `<p class="${cls}">${esc(s)}</p>` : "");
  let html = "";
  html += p("kicker", show("categories") && a.categories.map((c) => c.name).join(", "));
  html += `<h1>${esc(a.title)}</h1>`;
  html += p("subtitle", show("subtitle") && a.subtitle);
  html += p("byline", show("writers") && byline(a));
  html += p("meta", [ctx.siteName, a.edition?.label, statusLine(a)].filter(Boolean).join("  |  "));
  if (a.image && show("image")) {
    html += `<div class="photo">${await img(a.image.url, ctx.readUpload)}</div>`;
    html += p("caption", [show("imageCaption") && a.imageCaption, show("imageAttribution") && a.imageAttribution].filter(Boolean).join("  "));
  }
  if (show("body")) html += await withImages(a.body.html, ctx.readUpload);
  if (show("embedHtml") && a.embedHtml.trim()) html += p("meta", "[This page has an interactive game, which can't be shown on paper.]");
  for (const f of a.customFields) {
    if (show(f.key) && f.html) html += `<div><b>${esc(f.label)}:</b> ${await withImages(f.html, ctx.readUpload)}</div>`;
  }
  if (show("citations") && a.citations.html) {
    html += `<div class="rule"><b>Citations</b></div>${await withImages(a.citations.html, ctx.readUpload)}`;
  }
  return `<html><head><title>${esc(a.title)}</title><style>${CSS}</style></head><body>${html}</body></html>`;
}

/** One article as a .pdf file. */
export async function articleToPdf(a: ArticleRecord, ctx: RenderContext): Promise<Uint8Array> {
  const html = await articleHtml(a, ctx);
  const mupdf = await import("mupdf");
  const doc = mupdf.Document.openDocument(Buffer.from(html, "utf8"), "text/html");
  const buffer = new mupdf.Buffer();
  const writer = new mupdf.DocumentWriter(buffer, "pdf", "compress");
  const font = new mupdf.Font("Helvetica");
  try {
    doc.layout(PAGE.width, PAGE.height, 11);
    const pages = doc.countPages();
    for (let i = 0; i < pages; i++) {
      const page = doc.loadPage(i);
      const device = writer.beginPage([0, 0, PAGE.width, PAGE.height]);
      page.run(device, mupdf.Matrix.identity);
      const footer = new mupdf.Text();
      footer.showString(font, [8, 0, 0, -8, MARGIN, PAGE.height - 32], `Page ${i + 1} of ${pages}`);
      device.fillText(footer, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [0.45], 1);
      writer.endPage();
      page.destroy();
    }
    writer.close();
    return buffer.asUint8Array().slice(); // copy: the original lives in WASM memory we're about to free
  } finally {
    doc.destroy();
  }
}
