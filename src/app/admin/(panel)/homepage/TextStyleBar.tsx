"use client";
import { useLayoutEffect, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { FontOptions, type FontChoices } from "@/components/admin/FontOptions";
import { toLink } from "@/lib/homepage/rich";
import { MAX_SIZE, MIN_SIZE, textSlots, withStyle, type FontSlot, type TextStyle } from "@/lib/homepage/text-style";
import type { HomepageBlock } from "@/lib/homepage/types";

type Look = { size: number; bold: boolean; italic: boolean };

/** The size and so on that the block's text has now, whether chosen or usual: read from the page itself. */
function useLook(box: React.RefObject<HTMLElement | null>): Look {
  const [look, setLook] = useState<Look>({ size: 16, bold: false, italic: false });
  // After every change, since anything might have changed it. It settles at once, as the same look again is ignored.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current?.querySelector("[data-own]");
    if (!el) return;
    const css = getComputedStyle(el);
    const now = { size: Math.round(parseFloat(css.fontSize)), bold: Number(css.fontWeight) >= 600, italic: css.fontStyle === "italic" };
    setLook((was) => (was.size === now.size && was.bold === now.bold && was.italic === now.italic ? was : now));
  });
  return look;
}

/** The second row of a block's toolbar: its font, size, bold, italic and links. */
export function TextStyleBar({
  block,
  box,
  editor,
  fonts,
  onChange,
}: {
  block: HomepageBlock;
  /** The block on the page. */
  box: React.RefObject<HTMLElement | null>;
  /** For a text block, where its words are being typed. Null until that has loaded. */
  editor: Editor | null;
  fonts: FontChoices;
  onChange: (style: TextStyle | undefined) => void;
}) {
  const look = useLook(box);
  const slots = textSlots(block);
  const style = block.textStyle;
  const change = (part: TextStyle) => onChange(withStyle(style, part));
  return (
    <div role="group" aria-label="Text style" className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-1 pl-1.5">
      {slots.fonts.map((slot) => (
        <FontSelect key={slot.role} slot={slot} value={style?.fonts?.[slot.role]} fonts={fonts} onChange={(font) => change({ fonts: { [slot.role]: font } })} />
      ))}
      {slots.size && <Size key={look.size} label={slots.size} size={look.size} onChange={(size) => change({ size })} />}
      {slots.emphasis && (
        <div className="flex gap-0.5">
          <Btn label="Bold" on={look.bold} onClick={() => change({ bold: !look.bold })}><b>B</b></Btn>
          <Btn label="Italic" on={look.italic} onClick={() => change({ italic: !look.italic })}><i>I</i></Btn>
        </div>
      )}
      {block.type === "text" && (editor ? <WordStyles editor={editor} /> : <span className="text-xs text-neutral-500">Loading…</span>)}
      {/* Always here, so the other buttons don't move when the first choice is made. */}
      <button type="button" disabled={!style} onClick={() => onChange(undefined)} className="text-xs text-neutral-700 underline disabled:opacity-40">
        Usual style
      </button>
    </div>
  );
}

function FontSelect({ slot, value, fonts, onChange }: { slot: FontSlot; value: string | undefined; fonts: FontChoices; onChange: (font: string | undefined) => void }) {
  const known = !value || [fonts.serif, fonts.sans, fonts.added].some((list) => list.includes(value));
  return (
    <label className="flex items-center gap-1 text-xs text-neutral-500">
      {slot.label}
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="w-36 rounded border border-neutral-300 bg-white px-1 py-1 text-xs text-neutral-800"
      >
        <option value="">Usual font</option>
        {!known && <option value={value}>{value} (removed)</option>}
        <FontOptions fonts={fonts} />
      </select>
    </label>
  );
}

const inRange = (n: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(n)));
/** Bigger text takes bigger steps. */
const step = (size: number) => (size < 24 ? 1 : size < 48 ? 2 : 4);

function Size({ label, size, onChange }: { label: string; size: number; onChange: (size: number) => void }) {
  const [typed, setTyped] = useState(String(size));
  const apply = () => {
    const n = parseFloat(typed);
    if (!Number.isFinite(n)) setTyped(String(size));
    else if (inRange(n) !== size) onChange(inRange(n));
    else setTyped(String(size));
  };
  const edge = "px-2 py-1 text-xs hover:bg-neutral-100 disabled:opacity-30";
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-neutral-500">{label}</span>
      <div role="group" aria-label={label} className="flex overflow-hidden rounded border border-neutral-300 bg-white">
        <button type="button" aria-label="Smaller" title="Smaller" disabled={size <= MIN_SIZE} onMouseDown={keepTyping} onClick={() => onChange(inRange(size - step(size - 1)))} className={edge}>
          −
        </button>
        <input
          aria-label={`${label} in pixels`}
          inputMode="numeric"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply();
          }}
          className="w-9 border-x border-neutral-300 text-center text-xs"
        />
        <button type="button" aria-label="Bigger" title="Bigger" disabled={size >= MAX_SIZE} onMouseDown={keepTyping} onClick={() => onChange(inRange(size + step(size)))} className={edge}>
          +
        </button>
      </div>
    </div>
  );
}

/** Bold, italic, underline and links for the words selected in a text block. */
function WordStyles({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      link: e.isActive("link"),
      none: e.state.selection.empty,
    }),
  });
  const [address, setAddress] = useState<string | null>(null); // null when the link box is closed
  const href = address === null ? null : toLink(address);
  const chain = () => editor.chain().focus();
  const close = () => {
    setAddress(null);
    editor.commands.focus();
  };
  const apply = () => {
    if (!href) return;
    chain().extendMarkRange("link").setLink({ href }).run();
    setAddress(null);
  };

  if (address !== null)
    return (
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          aria-label="Link address"
          value={address}
          maxLength={500}
          placeholder="the1600.org, /category/news or an email"
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply();
            if (e.key === "Escape") {
              e.stopPropagation(); // closes only this, and keeps the block selected
              close();
            }
          }}
          className="w-64 rounded border border-neutral-300 px-1.5 py-1 text-xs"
        />
        <button type="button" disabled={!href} onClick={apply} className="rounded bg-neutral-900 px-2 py-1 text-xs text-white disabled:opacity-40">
          Link
        </button>
        <button type="button" onClick={close} className="px-1 text-xs text-neutral-700 underline">
          Cancel
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-0.5">
      <Btn label="Bold" on={s.bold} onClick={() => chain().toggleBold().run()}><b>B</b></Btn>
      <Btn label="Italic" on={s.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></Btn>
      <Btn label="Underline" on={s.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></Btn>
      <Btn
        label={s.none && !s.link ? "Select some words to link them" : s.link ? "Change the link" : "Link"}
        on={s.link}
        disabled={s.none && !s.link}
        onClick={() => setAddress((editor.getAttributes("link").href as string | undefined) ?? "")}
      >
        Link
      </Btn>
      {s.link && (
        <button type="button" onMouseDown={keepTyping} onClick={() => chain().extendMarkRange("link").unsetLink().run()} className="px-1 text-xs text-neutral-700 underline">
          Remove link
        </button>
      )}
    </div>
  );
}

/** Pressing a button would otherwise take the cursor out of the text. */
const keepTyping = (e: React.MouseEvent) => e.preventDefault();

function Btn({ label, on, disabled, onClick, children }: { label: string; on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={keepTyping}
      onClick={onClick}
      className={`min-w-7 rounded px-2 py-1 text-xs ${on ? "bg-neutral-900 text-white" : "text-neutral-800 enabled:hover:bg-neutral-200"} disabled:opacity-40`}
    >
      {children}
    </button>
  );
}
