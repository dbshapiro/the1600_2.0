"use client";
import { useLayoutEffect, useRef } from "react";
import { MAX_WORDS } from "@/lib/homepage/types";

/** What's been typed. Not innerText, which gives CAPITALS for text that's only styled that way. */
function read(el: HTMLElement, multiline: boolean) {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
  // Browsers keep an extra line break at the end, so the cursor has a line to be on.
  const text = (copy.textContent ?? "").replace(/\n$/, "");
  return multiline ? text : text.replace(/\s*\n\s*/g, " ");
}

/**
 * Words that can be typed over right where they are on the page, in whatever
 * style is around them. React doesn't draw what's inside (it would fight the
 * browser over the cursor): it's put in by the effect, and read back on input.
 */
export function EditableText({
  text,
  usual,
  label,
  multiline,
  max = MAX_WORDS,
  sample,
  onChange,
}: {
  text: string | undefined;
  /** Shown until something else is typed, and again if it's emptied. */
  usual: string;
  label: string;
  multiline: boolean;
  max?: number;
  /** Words that are only there as an example, so typing replaces them. */
  sample?: string;
  /** undefined: the same as usual. */
  onChange: (text: string | undefined) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const value = text ?? usual;

  useLayoutEffect(() => {
    const el = ref.current!;
    if (read(el, multiline) !== value) el.textContent = value;
  }, [value, multiline]);

  // Start typing at the end, as soon as it's selected.
  const isSample = useRef(value === sample);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!isSample.current) range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);

  return (
    <span
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-label={label}
      aria-multiline={multiline}
      spellCheck
      data-nodrag
      data-empty={value === "" || undefined} // not CSS's :empty, as browsers leave a <br> behind
      data-placeholder={usual || "Write something here…"}
      className="block min-w-4 cursor-text whitespace-pre-wrap outline-none select-text data-empty:before:opacity-40 data-empty:before:content-[attr(data-placeholder)]"
      onInput={(e) => {
        const typed = read(e.currentTarget, multiline);
        const kept = typed.slice(0, max);
        onChange(kept === usual ? undefined : kept);
      }}
      onBlur={(e) => {
        if (!read(e.currentTarget, multiline).trim()) onChange(undefined);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !multiline && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
