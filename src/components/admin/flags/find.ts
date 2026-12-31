/**
 * Locating a flag's anchor text on screen.
 *
 * Anchors are the text just BEFORE a suspected gap. We search for the last
 * line of the anchor (anchors can span a paragraph break) and put the cursor
 * right after it.
 */

const lastLine = (anchor: string) => anchor.split("\n").filter(Boolean).pop()?.replace(/\s+/g, " ").trim() ?? "";

export function findInTextarea(el: HTMLTextAreaElement | null, anchor: string): boolean {
  if (!el) return false;
  const needle = lastLine(anchor);
  if (!needle) return false;
  const idx = el.value.replace(/[ \t]+/g, " ").indexOf(needle);
  // Fall back to the original value if whitespace normalisation shifted things.
  const at = idx >= 0 && el.value.indexOf(needle) >= 0 ? el.value.indexOf(needle) : idx;
  if (at < 0) return false;
  el.focus();
  el.setSelectionRange(at, at + needle.length);
  // Scroll the textarea so the selection is visible (roughly by line count).
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20;
  const lines = el.value.slice(0, at).split("\n").length;
  el.scrollTop = Math.max(0, lines * lineHeight - el.clientHeight / 2);
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  return true;
}

/** Build a DOM Range for `needle` inside `root`'s text, even across formatting (bold/italic) boundaries. */
function rangeFor(root: Element, needle: string): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let all = "";
  const starts: number[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    starts.push(all.length);
    nodes.push(n as Text);
    all += (n as Text).data;
  }
  const at = all.replace(/\s/g, " ").indexOf(needle);
  if (at < 0) return null;
  const locate = (offset: number) => {
    let i = starts.length - 1;
    while (i > 0 && starts[i] > offset) i--;
    return { node: nodes[i], offset: Math.min(offset - starts[i], nodes[i].data.length) };
  };
  const s = locate(at);
  const e = locate(at + needle.length);
  const r = document.createRange();
  r.setStart(s.node, s.offset);
  r.setEnd(e.node, e.offset);
  return r;
}

/** Search paragraph by paragraph so an anchor never matches across two blocks. */
function findRange(containerId: string, anchor: string): Range | null {
  const root = document.getElementById(containerId)?.querySelector(".tiptap") ?? document.getElementById(containerId);
  const needle = lastLine(anchor);
  if (!root || !needle) return null;
  for (const block of Array.from(root.querySelectorAll("p, h2, h3, h4, li, blockquote"))) {
    const r = rangeFor(block, needle);
    if (r) return r;
  }
  return null;
}

export function findInRichText(containerId: string, anchor: string): boolean {
  const r = findRange(containerId, anchor);
  if (!r) return false;
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
  (r.startContainer.parentElement as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: "smooth" });
  return true;
}

/**
 * Yellow-highlight every anchor with the CSS Custom Highlight API. This paints
 * over the text without changing the document, so the highlight can never be
 * saved into the article. Re-applied whenever the editor's content changes.
 * Returns a cleanup function.
 */
export function highlightAnchors(items: { containerId: string; anchor: string }[]): () => void {
  type HighlightCtor = new (...ranges: Range[]) => unknown;
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const Ctor = (window as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (!registry || !Ctor) return () => {};
  // Added from here, not globals.css, because Turbopack (the `npm run dev` builder) can't read ::highlight() rules.
  if (!document.getElementById("flag-anchor-style")) {
    const style = document.createElement("style");
    style.id = "flag-anchor-style";
    style.textContent = "::highlight(flag-anchors) { background-color: #fde68a; color: inherit; }";
    document.head.append(style);
  }
  const apply = () => {
    const ranges = items.map((i) => findRange(i.containerId, i.anchor)).filter((r): r is Range => !!r);
    registry.set("flag-anchors", new Ctor(...ranges));
  };
  apply();
  const observers = [...new Set(items.map((i) => i.containerId))]
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => !!el)
    .map((el) => {
      const o = new MutationObserver(apply);
      o.observe(el, { subtree: true, childList: true, characterData: true });
      return o;
    });
  // The editor mounts after hydration; try again shortly in case it wasn't there yet.
  const t = setTimeout(apply, 500);
  return () => {
    clearTimeout(t);
    observers.forEach((o) => o.disconnect());
    registry.delete("flag-anchors");
  };
}
