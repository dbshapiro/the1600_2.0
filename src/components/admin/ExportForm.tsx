"use client";
import { useState } from "react";
import { ArticleSearch, type SearchableArticle } from "./ArticleSearch";
import { btnPrimary, btnSecondary, card } from "./ui";

type Count = { published: number; drafts: number };
export type ExportOption = { id: string; label: string } & Count;
type What = "all" | "edition" | "category" | "article" | "articles";

const FORMATS = [
  { id: "pdf", label: "PDF", help: "to print or share" },
  { id: "rtf", label: "RTF", help: "to edit in Word, Google Docs or Pages" },
  { id: "txt", label: "Plain text", help: "opens in anything" },
];

export function ExportForm({
  all,
  editions,
  categories,
  articles,
  selected,
  start,
  importMb,
}: {
  all: Count;
  editions: ExportOption[];
  categories: ExportOption[];
  articles: SearchableArticle[];
  /** Articles ticked in the article list before coming here. */
  selected: ({ ids: string[] } & Count) | null;
  start: { edition?: string; category?: string };
  importMb: number;
}) {
  const [what, setWhat] = useState<What>(selected ? "articles" : start.edition ? "edition" : start.category ? "category" : "all");
  const [edition, setEdition] = useState(start.edition ?? editions[0]?.id ?? "");
  const [category, setCategory] = useState(start.category ?? categories[0]?.id ?? "");
  const [article, setArticle] = useState<SearchableArticle | null>(null);
  const [formats, setFormats] = useState(FORMATS.map((f) => f.id));
  const [drafts, setDrafts] = useState(true);
  const [imports, setImports] = useState(true);
  const [started, setStarted] = useState(false);

  const none: Count = { published: 0, drafts: 0 };
  const count =
    what === "all" ? all : what === "articles" ? (selected ?? none) : ((what === "edition" ? editions : categories).find((o) => o.id === (what === "edition" ? edition : category)) ?? none);
  // Articles picked one by one are always included, draft or not.
  const withDrafts = drafts || what === "articles";
  const total = count.published + (withDrafts ? count.drafts : 0);

  const query = new URLSearchParams({ scope: what });
  if (what === "edition") query.set("id", edition);
  if (what === "category") query.set("id", category);
  if (what === "articles") query.set("id", selected?.ids.join(",") ?? "");
  if (formats.length) query.set("formats", formats.join(","));
  if (withDrafts) query.set("drafts", "1");
  if (what === "all" && imports) query.set("imports", "1");

  // The whole site is worth saving even with no articles (writers, sections, design).
  const ready = total > 0 || what === "all";
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setStarted(false);
  };

  return (
    <div className={`${card} divide-y`}>
      <Group title="What do you want to save?">
        {selected && (
          <Choice checked={what === "articles"} onSelect={() => change(setWhat)("articles")} label={`The ${selected.ids.length} article${selected.ids.length === 1 ? "" : "s"} you selected`} />
        )}
        <Choice checked={what === "all"} onSelect={() => change(setWhat)("all")} label="The whole website" help="A full backup: every article, photo, writer and setting." />
        <Choice checked={what === "edition"} onSelect={() => change(setWhat)("edition")} label="One edition">
          <Select label="Edition" options={editions} value={edition} onChange={change(setEdition)} onFocus={() => change(setWhat)("edition")} />
        </Choice>
        <Choice checked={what === "category"} onSelect={() => change(setWhat)("category")} label="One section">
          <Select label="Section" options={categories} value={category} onChange={change(setCategory)} onFocus={() => change(setWhat)("category")} />
        </Choice>
        <Choice checked={what === "article"} onSelect={() => change(setWhat)("article")} label="One article" />
        {what === "article" && <ArticleSearch articles={articles} chosen={article} onChoose={setArticle} />}
      </Group>

      {what === "article" ? (
        <ArticleDownloads article={article} />
      ) : (
        <>
          <Group title="Save each article as">
            {FORMATS.map((f) => (
              <label key={f.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formats.includes(f.id)}
                  onChange={(e) => change(setFormats)(e.target.checked ? [...formats, f.id] : formats.filter((x) => x !== f.id))}
                />
                {f.label} <span className="text-neutral-500">{f.help}</span>
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked disabled />
              JSON <span className="text-neutral-500">always included, because it&apos;s what a website gets rebuilt from</span>
            </label>
          </Group>

          {what !== "articles" && (count.drafts > 0 || (what === "all" && importMb > 0)) && (
            <Group title="Also include">
              {count.drafts > 0 && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={drafts} onChange={(e) => change(setDrafts)(e.target.checked)} />
                  {count.drafts} unpublished draft{count.drafts === 1 ? "" : "s"} <span className="text-neutral-500">marked “DRAFT” in the files</span>
                </label>
              )}
              {what === "all" && importMb > 0 && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={imports} onChange={(e) => change(setImports)(e.target.checked)} />
                  Imports and their original PDF and Word files <span className="text-neutral-500">about {importMb} MB</span>
                </label>
              )}
            </Group>
          )}

          <div className="flex flex-wrap items-center gap-4 p-4">
            {ready ? (
              // A plain link: the browser shows its own download progress, and this page stays usable.
              <a href={`/api/admin/export?${query}`} download onClick={() => setStarted(true)} className={btnPrimary}>
                Download zip
              </a>
            ) : (
              <button type="button" disabled className={btnPrimary}>
                Download zip
              </button>
            )}
            <p role="status" className="text-sm text-neutral-600">
              {started
                ? "Your download has started. Big exports can take a few minutes; keep this browser open until it finishes."
                : `${total} article${total === 1 ? "" : "s"}${what === "all" ? ", plus writers, sections and design" : ""}`}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="space-y-3 p-4 text-sm">
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </div>
  );
}

/** One article is one file, so each button downloads right away; no zip needed. */
function ArticleDownloads({ article }: { article: SearchableArticle | null }) {
  if (!article) return <p className="p-4 text-sm text-neutral-600">Choose an article to see its downloads.</p>;
  const href = (format: string) => `/api/admin/export/article/${article.id}?format=${format}`;
  return (
    <>
      <div className="flex flex-wrap items-center gap-4 p-4 text-sm">
        <a href={href("json")} download className={btnPrimary}>
          Download backup
        </a>
        <span className="text-neutral-600">A .json file with the text and photos. The Import page can put it back.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 p-4 text-sm">
        <span className="mr-2">Or a copy to read:</span>
        {FORMATS.map((f) => (
          <a key={f.id} href={href(f.id)} download title={f.help} className={btnSecondary}>
            {f.label}
          </a>
        ))}
      </div>
    </>
  );
}

function Choice({ checked, onSelect, label, help, children }: { checked: boolean; onSelect: () => void; label: string; help?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <label className="flex min-w-32 items-center gap-2">
        <input type="radio" name="what" checked={checked} onChange={onSelect} />
        {label}
      </label>
      {help && <span className="text-neutral-500">{help}</span>}
      {children}
    </div>
  );
}

function Select({ label, options, value, onChange, onFocus }: { label: string; options: ExportOption[]; value: string; onChange: (v: string) => void; onFocus: () => void }) {
  return (
    <select aria-label={label} value={value} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} className="rounded border bg-white px-2 py-1">
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label} ({o.published + o.drafts})
        </option>
      ))}
    </select>
  );
}
