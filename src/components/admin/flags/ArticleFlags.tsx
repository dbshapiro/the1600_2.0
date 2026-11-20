"use client";
import type { FlagView } from "@/lib/import/flags";
import { FlagList } from "./FlagList";

/**
 * Flags shown above the article editor. The rich-text editors are rendered
 * with id = field key ("body", "citations"), which is how "Show me" and the
 * yellow highlights find the right editor.
 */
export function ArticleFlags({ flags }: { flags: FlagView[] }) {
  return <FlagList flags={flags} title="Things to check from the import" target={{ kind: "rich", containerId: (field) => (field === "citations" ? "citations" : "body") }} />;
}
