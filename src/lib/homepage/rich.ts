/**
 * Bold, italic, underline and links inside a text block.
 *
 * A block keeps its words as plain `text`, with `marks` beside it saying which
 * characters look different. So text from before this existed still works, and
 * a backup can be read by anything. The editor (Tiptap) has its own format,
 * which toDoc() and fromDoc() convert to and from.
 */
export type Look = { bold?: boolean; italic?: boolean; underline?: boolean; href?: string };
/** Characters `from` up to (not including) `to`. */
export type Mark = { from: number; to: number } & Look;
export type Segment = { text: string } & Look;

const LINK = /^(\/(?!\/)|https?:\/\/|mailto:)/i;
/** Same-site paths, web addresses and email only. Blocks `javascript:` links. */
export const isSafeLink = (href: string) => LINK.test(href) && !/[\s\\]/.test(href) && href.length <= 500;

/** What someone typed, as a link: "the1600.org" and "a@b.org" are completed. Null if it can't be one. */
export function toLink(typed: string): string | null {
  const t = typed.trim();
  const full = LINK.test(t) ? t : /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(t) ? `mailto:${t}` : /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(t) ? `https://${t}` : "";
  return isSafeLink(full) ? full : null;
}

const look = ({ bold, italic, underline, href }: Look): Look => ({
  ...(bold && { bold }),
  ...(italic && { italic }),
  ...(underline && { underline }),
  ...(href && isSafeLink(href) && { href }),
});
const same = (a: Look, b: Look) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.href === b.href;

/** The text cut into pieces that each look the same. Copes with marks that overlap or run past the end. */
export function segments(text: string, marks: readonly Mark[] = []): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  const upTo = (end: number, l: Look) => {
    if (end > at) out.push({ text: text.slice(at, end), ...l });
    at = Math.max(at, end);
  };
  for (const m of [...marks].sort((a, b) => a.from - b.from)) {
    upTo(Math.min(m.from, text.length), {});
    upTo(Math.min(m.to, text.length), look(m));
  }
  upTo(text.length, {});
  return out;
}

/** The parts of Tiptap's format used here. */
export type DocNode = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: DocNode[] };

/** Each line of the text becomes a paragraph. */
export function toDoc(text: string, marks?: readonly Mark[]): DocNode {
  const lines: DocNode[][] = [[]];
  for (const { text: piece, href, ...l } of segments(text, marks)) {
    const nodeMarks = [
      ...(["bold", "italic", "underline"] as const).filter((k) => l[k]).map((type) => ({ type })),
      ...(href ? [{ type: "link", attrs: { href } }] : []),
    ];
    piece.split("\n").forEach((words, i) => {
      if (i) lines.push([]);
      if (words) lines.at(-1)!.push({ type: "text", text: words, ...(nodeMarks.length && { marks: nodeMarks }) });
    });
  }
  return { type: "doc", content: lines.map((content) => ({ type: "paragraph", ...(content.length && { content }) })) };
}

export function fromDoc(doc: DocNode): { text: string; marks?: Mark[] } {
  let text = "";
  const marks: Mark[] = [];
  (doc.content ?? []).forEach((line, i) => {
    if (i) text += "\n";
    for (const node of line.content ?? []) {
      const from = text.length;
      text += node.type === "hardBreak" ? "\n" : (node.text ?? "");
      const has = (type: string) => node.marks?.find((m) => m.type === type);
      const l = look({ bold: !!has("bold"), italic: !!has("italic"), underline: !!has("underline"), href: has("link")?.attrs?.href as string | undefined });
      if (!Object.keys(l).length || text.length === from) continue;
      const last = marks.at(-1);
      if (last && last.to === from && same(last, l)) last.to = text.length;
      else marks.push({ from, to: text.length, ...l });
    }
  });
  return marks.length ? { text, marks } : { text };
}
