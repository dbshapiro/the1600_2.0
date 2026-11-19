"use client";
import { useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { richTextExtensions } from "@/lib/richtext";

/**
 * Tiptap rich-text editor. Uses the exact same `richTextExtensions` as the
 * public renderer (src/lib/richtext-server.ts), so anything you can create
 * here can be displayed on the site.
 *
 * Uncontrolled after mount: `value` is the initial document; changes are
 * reported through onChange as Tiptap JSON.
 */
export function RichTextEditor({
  value,
  onChange,
  minHeight = "12rem",
  id,
}: {
  value: JSONContent | null | undefined;
  onChange: (doc: JSONContent) => void;
  minHeight?: string;
  id?: string;
}) {
  const editor = useEditor({
    extensions: richTextExtensions,
    content: value ?? undefined,
    // Tiptap v3 would otherwise try to render during server-side rendering,
    // where there's no DOM, and React would complain about a hydration mismatch.
    immediatelyRender: false,
    editorProps: { attributes: { class: "tiptap prose-article !text-base px-3 py-2", style: `min-height:${minHeight}` } },
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
  });

  return (
    <div className="rounded border bg-white focus-within:ring-2 focus-within:ring-neutral-300" id={id}>
      {editor ? <Toolbar editor={editor} /> : <div className="h-10 border-b bg-neutral-50" />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  // useEditorState re-renders the toolbar only when these values change
  // (Tiptap v3 doesn't re-render the whole component on every keystroke).
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      href: (e.getAttributes("link").href as string | undefined) ?? "",
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const chain = () => editor.chain().focus();

  function applyLink() {
    const url = href.trim();
    if (!url) chain().extendMarkRange("link").unsetLink().run();
    else {
      const safe = /^(https?:|mailto:|\/|#)/i.test(url) ? url : `https://${url}`;
      chain().extendMarkRange("link").setLink({ href: safe }).run();
    }
    setLinkOpen(false);
  }

  return (
    <div className="border-b bg-neutral-50">
      <div className="flex flex-wrap items-center gap-0.5 p-1">
        <Btn label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()}>
          <b>B</b>
        </Btn>
        <Btn label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()}>
          <i>I</i>
        </Btn>
        <Sep />
        <Btn label="Heading 2" active={s.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          H2
        </Btn>
        <Btn label="Heading 3" active={s.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          H3
        </Btn>
        <Sep />
        <Btn label="Bullet list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
          • List
        </Btn>
        <Btn label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
          1. List
        </Btn>
        <Btn label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
          ❝
        </Btn>
        <Btn
          label="Link"
          active={s.link || linkOpen}
          onClick={() => {
            setHref(s.href);
            setLinkOpen((o) => !o);
          }}
        >
          Link
        </Btn>
        <Sep />
        <Btn label="Undo" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
          ↶
        </Btn>
        <Btn label="Redo" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
          ↷
        </Btn>
      </div>
      {linkOpen && (
        <div className="flex flex-wrap items-center gap-2 border-t px-2 py-1.5 text-sm">
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
              if (e.key === "Escape") setLinkOpen(false);
            }}
            placeholder="https://example.com"
            className="min-w-0 flex-1 rounded border px-2 py-1"
          />
          <button type="button" onClick={applyLink} className="rounded bg-neutral-900 px-2 py-1 text-white">
            {href.trim() ? "Apply" : "Remove link"}
          </button>
          <button type="button" onClick={() => setLinkOpen(false)} className="px-2 py-1 text-neutral-600">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function Btn({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // keep the editor's selection when clicking toolbar buttons
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`min-w-8 rounded px-2 py-1 text-sm ${active ? "bg-neutral-900 text-white" : "hover:bg-neutral-200"} disabled:opacity-30`}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-neutral-300" />;
