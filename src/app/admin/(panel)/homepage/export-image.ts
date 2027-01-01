import { closeGaps } from "@/lib/homepage/grid";
import { jpegToPdf } from "@/lib/homepage/jpeg-pdf";
import type { CardMap, HomepageLayoutData } from "@/lib/homepage/types";
import { EXPORT_DRAWN, EXPORT_READY, EXPORT_URL, type ExportLayout } from "./export-message";

/**
 * Saves the layout in the editor as a picture or PDF, header and footer
 * included. All in the browser: the server has no browser to take a picture with.
 *
 *  1. Draw the real page in a hidden <iframe>, at desktop width.
 *  2. Copy it into an SVG picture. SVG can hold HTML (<foreignObject>), but a
 *     picture can't load other files, so styles, fonts and photos go inside it.
 *  3. Paint that on a <canvas>, which can save itself as PNG or JPEG.
 *
 * It only knows the CSS and pictures the homepage uses now. If blocks ever get
 * something else (say, video), check an export.
 */

export type ExportFormat = "pdf" | "png" | "jpg";

const WIDTH = 1200;
/** Browsers refuse canvases bigger than about this. */
const MAX_SIDE = 16_000;

export async function exportHomepage(format: ExportFormat, { blocks, colors }: HomepageLayoutData, cards: CardMap): Promise<{ missingPhotos: number }> {
  // Leave out unavailable stories, as the public page does.
  const visible = blocks.filter((b) => b.type !== "article" || cards[b.articleId]);
  const page = visible.length < blocks.length ? closeGaps(visible) : visible;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;height:900px;border:0`;
  try {
    await drawInFrame(frame, { type: "homepage-export-layout", blocks: page, colors, cards });
    const { svg, height, missingPhotos } = await pageToSvg(frame.contentDocument!, frame.contentWindow!);
    const canvas = await paint(svg, height);
    const image = await new Promise<Blob | null>((done) => canvas.toBlob(done, format === "png" ? "image/png" : "image/jpeg", 0.92));
    if (!image) throw new Error("This browser couldn’t make the picture. Try Chrome.");
    const file =
      format === "pdf"
        ? new Blob([jpegToPdf(new Uint8Array(await image.arrayBuffer()), canvas.width, canvas.height, WIDTH, height)], { type: "application/pdf" })
        : image;
    download(file, `homepage-${new Date().toLocaleDateString("en-CA")}.${format}`); // en-CA writes dates as 2026-12-30
    return { missingPhotos };
  } finally {
    frame.remove();
  }
}

function drawInFrame(frame: HTMLIFrameElement, layout: ExportLayout) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
      if (e.data === EXPORT_READY) frame.contentWindow!.postMessage(layout, location.origin);
      if (e.data === EXPORT_DRAWN) {
        stop();
        resolve();
      }
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error("The page took too long to draw, so nothing was exported. Reload and try again."));
    }, 30_000);
    window.addEventListener("message", onMessage);
    frame.src = EXPORT_URL;
    document.body.append(frame);
  });
}

async function pageToSvg(doc: Document, win: Window) {
  void doc.body.offsetHeight; // laying out the text is what makes the browser ask for its fonts
  await doc.fonts.ready;
  const height = Math.ceil(doc.documentElement.scrollHeight);

  const page = doc.querySelector("[data-export]")!.cloneNode(true) as HTMLElement;
  page.querySelector('footer a[href="/admin"]')?.remove(); // of no use on paper
  let missingPhotos = 0;
  await Promise.all(
    [...page.querySelectorAll("img")].map(async (img) => {
      img.removeAttribute("loading");
      const data = await fetchAsDataUrl(img.src);
      if (data) return img.setAttribute("src", data);
      missingPhotos++;
      img.removeAttribute("src");
    }),
  );

  const sheets = [...doc.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')];
  const css = (await Promise.all(sheets.map((s) => (s instanceof (win as typeof window).HTMLLinkElement ? fetch(s.href).then((r) => r.text()) : (s.textContent ?? ""))))).join("\n");
  const styles = await embedFonts(css, win);

  const xml = new XMLSerializer().serializeToString(page).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""); // characters XML forbids
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}"><foreignObject width="100%" height="100%">` +
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><style>${styles.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</style></head>` +
    `<body class="${doc.body.className}">${xml}</body></html></foreignObject></svg>`;
  return { svg, height, missingPhotos };
}

/** Put the font files this page really used inside the CSS, and drop the @font-face rules for the rest. */
async function embedFonts(css: string, win: Window) {
  const used = new Set(win.performance.getEntriesByType("resource").map((r) => r.name));
  const rules = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  const embedded = await Promise.all(
    rules.map(async (rule) => {
      // Our copy is listed first, then Google's as a spare; take whichever the browser loaded.
      const url = [...rule.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => new URL(m[1], location.href).href).find((u) => used.has(u));
      const data = url && (await fetchAsDataUrl(url));
      return data ? rule.replace(/src:[^;}]*/, `src:url("${data}") format("woff2")`) : "";
    }),
  );
  let i = 0;
  return css.replace(/@font-face\s*\{[^}]*\}/g, () => embedded[i++]);
}

async function paint(svg: string, height: number) {
  const image = new Image();
  // A data: address, because browsers won't let a canvas be saved after painting a blob: one with HTML in it.
  image.src = await toDataUrl(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  await image.decode();
  const scale = Math.min(2, MAX_SIDE / height); // twice the size, so text stays sharp
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(WIDTH * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d")!;
  // Safari can say it's ready before the fonts and photos inside are, so paint again after a moment.
  for (const wait of [0, 300]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url);
    return r.ok ? await toDataUrl(await r.blob()) : null;
  } catch {
    return null;
  }
}

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function download(file: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
