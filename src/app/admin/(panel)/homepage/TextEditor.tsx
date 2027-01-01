"use client";
import { useEffect } from "react";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { SAMPLE_TEXT } from "@/lib/homepage/arrange";
import { fromDoc, isSafeLink, toDoc, type DocNode } from "@/lib/homepage/rich";
import { MAX_TEXT, type TextBlock } from "@/lib/homepage/types";

/** Refuses typing or pasting that would make the text too long to save. */
const Limit = Extension.create({
  name: "limit",
  addProseMirrorPlugins: () => [
    new Plugin({ filterTransaction: (tr) => !tr.docChanged || tr.doc.textBetween(0, tr.doc.content.size, "\n", "\n").length <= MAX_TEXT }),
  ],
});

/** Only what a text block can hold (see rich.ts). Anything else is left out when pasting. */
const extensions = [
  StarterKit.configure({
    blockquote: false, bulletList: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false, heading: false,
    horizontalRule: false, listItem: false, listKeymap: false, orderedList: false, strike: false, trailingNode: false,
    link: {
      openOnClick: false,
      defaultProtocol: "https",
      isAllowedUri: (url) => isSafeLink(url),
      HTMLAttributes: { class: "text-accent underline underline-offset-2" },
    },
  }),
  Limit,
];

/**
 * Types in a text block, right where it is on the page. Loaded only when
 * needed, as Tiptap is big. It reads the block once, when it opens.
 */
export default function TextEditor({
  block,
  onChange,
  onEditor,
}: {
  block: TextBlock;
  onChange: (patch: Pick<TextBlock, "text" | "marks">) => void;
  /** Hands the editor to the toolbar, and null when it's gone. */
  onEditor: (editor: Editor | null) => void;
}) {
  const editor = useEditor({
    extensions,
    content: toDoc(block.text, block.marks),
    immediatelyRender: true, // this is never drawn on the server
    autofocus: block.text === SAMPLE_TEXT ? "all" : "end",
    editorProps: { attributes: { role: "textbox", "aria-label": "Text", "aria-multiline": "true", class: "min-h-0! cursor-text select-text" } },
    onUpdate: ({ editor: e }) => {
      const { text, marks } = fromDoc(e.getJSON() as DocNode);
      onChange({ text, marks });
    },
  });
  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor, onEditor]);
  return <EditorContent editor={editor} data-nodrag />;
}
