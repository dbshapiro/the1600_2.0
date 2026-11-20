"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { isProviderId, PROVIDERS } from "@/lib/ai/providers";
import { ImageUpload } from "@/components/admin/ImageUpload";
import { matchWriter, splitWriters } from "@/lib/import/match";
import type { PagePreview, ParsedArticle } from "@/lib/import/types";
import type { FlagView } from "@/lib/import/flags";
import { FlagList } from "@/components/admin/flags/FlagList";
import {
  addItem,
  createCategory,
  createDrafts,
  createEditionFromText,
  deleteItem,
  deleteJob,
  duplicateItem,
  mergeIntoPrevious,
  moveItem,
  publishAll,
  rerunJob,
  retryJob,
  saveItem,
  setItemImage,
  setJobEdition,
  type ReviewItem,
} from "./actions";

type FileInfo = { id: string; filename: string; status: string; error: string; pages: PagePreview[] };
type Option = { id: string; label?: string; name?: string };
type CustomField = { key: string; label: string; type: string; helpText: string };
type CommitOutcome = Awaited<ReturnType<typeof createDrafts>>;

const input = "w-full rounded border bg-white px-2 py-1.5 text-sm";
const SAVE_DELAY = 700;

export function ReviewClient(props: {
  job: { id: string; kind: string; status: string; error: string; editionId: string | null };
  files: FileInfo[];
  initialItems: ReviewItem[];
  editions: Option[];
  initialCategories: Option[];
  writers: Option[];
  customFields: CustomField[];
  flags: FlagView[];
  aiName: string | null;
}) {
  const { job, files, editions: initialEditions, writers, customFields } = props;
  const [flags, setFlags] = useState(props.flags);
  const jobFlags = flags.filter((f) => !f.importItemId);
  const flagsFor = (itemId: string) => flags.filter((f) => f.importItemId === itemId);
  const openFlagCount = flags.filter((f) => !f.resolvedAt).length;
  const mergeFlags = (changed: FlagView[]) => setFlags((cur) => cur.map((f) => changed.find((c) => c.id === f.id) ?? f));
  const [items, setItems] = useState(props.initialItems);
  const [categories, setCategories] = useState(props.initialCategories);
  const [editions, setEditions] = useState(initialEditions);
  const [jobEdition, setJobEditionState] = useState(job.editionId ?? "");
  const [activeId, setActiveId] = useState<string | null>(props.initialItems[0]?.id ?? null);
  const [view, setView] = useState<{ fileId: string; page: number }>({ fileId: files[0]?.id ?? "", page: 1 });
  const [saving, setSaving] = useState<Record<string, "saving" | "saved" | "error">>({});
  const [outcome, setOutcome] = useState<CommitOutcome | null>(null);
  const [published, setPublished] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const fileById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const active = items.find((i) => i.id === activeId) ?? null;
  const viewFile = fileById.get(view.fileId) ?? files[0];
  const preview = viewFile?.pages.find((p) => p.page === view.page) ?? viewFile?.pages[0];

  // Edition named on the cover that doesn't exist yet (from the parser's warning).
  const missingEdition = useMemo(() => {
    for (const i of items) for (const w of i.data.warnings) {
      const m = w.match(/^Edition “(.+)” doesn't exist/);
      if (m) return m[1];
    }
    return null;
  }, [items]);

  function focus(item: ReviewItem) {
    setActiveId(item.id);
    const fileId = item.fileId ?? files[0]?.id;
    if (fileId) setView({ fileId, page: item.data.pages[0] ?? 1 });
  }

  // Autosave: edits update local state immediately; the server write is
  // debounced so typing doesn't send a request per keystroke.
  function update(id: string, patch: Partial<ParsedArticle>) {
    setItems((cur) => cur.map((i) => (i.id === id ? { ...i, data: { ...i.data, ...patch } } : i)));
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(async () => {
        timers.current.delete(id);
        const latest = itemsRef.current.find((i) => i.id === id);
        if (!latest) return;
        setSaving((s) => ({ ...s, [id]: "saving" }));
        try {
          await saveItem(id, latest.data);
          setSaving((s) => ({ ...s, [id]: "saved" }));
        } catch {
          setSaving((s) => ({ ...s, [id]: "error" }));
        }
      }, SAVE_DELAY),
    );
  }

  // Flush pending saves before structural changes or leaving the page.
  async function flushSaves() {
    const ids = [...timers.current.keys()];
    for (const id of ids) clearTimeout(timers.current.get(id));
    timers.current.clear();
    for (const id of ids) {
      const it = itemsRef.current.find((i) => i.id === id);
      if (it) await saveItem(id, it.data);
    }
  }
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (timers.current.size) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function structural(fn: () => Promise<ReviewItem[]>) {
    setError(null);
    startTransition(async () => {
      try {
        await flushSaves();
        setItems(await fn());
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }

  function runCommit() {
    setError(null);
    startTransition(async () => {
      try {
        await flushSaves();
        const res = await createDrafts(job.id);
        setOutcome(res);
        const byItem = new Map(res.results.map((r) => [r.itemId, r.articleId]));
        setItems((cur) => cur.map((i) => (byItem.has(i.id) ? { ...i, articleId: byItem.get(i.id)! } : i)));
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }

  const toCreate = items.filter((i) => !i.articleId && !i.data.skip).length;
  const created = items.filter((i) => i.articleId).length;

  return (
    <div className="space-y-4">
      {/* ---------- toolbar ---------- */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-white p-4">
        <label className="block">
          <span className="text-xs font-medium text-neutral-600">Edition for all articles</span>
          <select
            className={`${input} min-w-48`}
            value={jobEdition}
            onChange={(e) => {
              const v = e.target.value;
              setJobEditionState(v);
              structural(() => setJobEdition(job.id, v || null));
            }}
          >
            <option value="">No edition</option>
            {editions.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        {missingEdition && !jobEdition && (
          <button
            type="button"
            className="rounded border px-3 py-1.5 text-sm hover:bg-neutral-50"
            onClick={() =>
              startTransition(async () => {
                try {
                  const ed = await createEditionFromText(job.id, missingEdition);
                  setEditions((cur) => (cur.some((e) => e.id === ed.id) ? cur : [{ id: ed.id, label: ed.label }, ...cur]));
                  setJobEditionState(ed.id);
                  setItems((cur) => cur.map((i) => (i.articleId ? i : { ...i, data: { ...i.data, editionId: ed.id, warnings: i.data.warnings.filter((w) => !w.startsWith("Edition “")) } })));
                } catch (e) {
                  setError((e as Error).message);
                }
              })
            }
          >
            Create edition “{missingEdition}”
          </button>
        )}
        <div className="text-sm text-neutral-600">
          {items.length} item{items.length === 1 ? "" : "s"} · {created} created · {toCreate} to create
          {openFlagCount > 0 && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-amber-900">⚑ {openFlagCount} to check</span>}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {props.aiName && toCreate > 0 && (
            <button
              type="button"
              disabled={pending}
              className="rounded border px-3 py-1.5 text-sm hover:bg-neutral-50"
              title={`Scrape the text again and ask ${props.aiName} to re-organize it. Articles that already have drafts are kept.`}
              onClick={() => {
                if (!confirm("Re-run the AI organizing? Articles that don't have drafts yet will be replaced, including your edits and their open flags.")) return;
                startTransition(async () => {
                  try {
                    await flushSaves();
                    await rerunJob(job.id);
                    window.location.reload();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                });
              }}
            >
              Re-run AI organizing
            </button>
          )}
          {files.some((f) => f.pages.length > 0) && (
            <Link href={`/admin/import/${job.id}/images`} className="rounded border px-3 py-1.5 text-sm hover:bg-neutral-50">
              PDF images →
            </Link>
          )}
          {job.status === "FAILED" || files.some((f) => f.status === "FAILED") ? (
            <button type="button" className="rounded border px-3 py-1.5 text-sm" onClick={() => startTransition(() => retryJob(job.id))}>
              Retry failed files
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
            onClick={() => {
              if (confirm("Delete this import? Drafts already created are kept.")) startTransition(() => deleteJob(job.id));
            }}
          >
            Delete import
          </button>
          <button
            type="button"
            disabled={pending || toCreate === 0}
            onClick={runCommit}
            className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white disabled:opacity-40"
          >
            {pending ? "Working…" : `Create ${toCreate} draft${toCreate === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>

      {jobFlags.length > 0 && <FlagList flags={jobFlags} title="Text not placed in any article" onChange={mergeFlags} />}

      {job.error && <pre className="whitespace-pre-wrap rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{job.error}</pre>}
      {error && <p className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {(outcome || created > 0) && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 space-y-2 text-sm">
          {outcome && (
            <p className="font-medium">
              {outcome.results.filter((r) => r.created).length} draft{outcome.results.filter((r) => r.created).length === 1 ? "" : "s"} created
              {outcome.errors.length ? `, ${outcome.errors.length} failed` : ""}.
            </p>
          )}
          {outcome?.errors.map((e) => (
            <p key={e} className="text-red-700">
              {e}
            </p>
          ))}
          <ul className="grid gap-1 sm:grid-cols-2">
            {items
              .filter((i) => i.articleId)
              .map((i) => (
                <li key={i.id}>
                  <Link href={`/admin/articles/${i.articleId}`} className="underline">
                    {i.data.title}
                  </Link>
                </li>
              ))}
          </ul>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              disabled={pending}
              className="rounded border border-green-700 px-3 py-1.5 text-green-800 hover:bg-green-100"
              onClick={() => {
                if (!confirm("Publish every article created from this import?")) return;
                startTransition(async () => {
                  const r = await publishAll(job.id);
                  setPublished(r.published);
                });
              }}
            >
              Publish all
            </button>
            {published !== null && <span>{published} article{published === 1 ? "" : "s"} published.</span>}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ---------- page preview ---------- */}
        <div className="lg:sticky lg:top-4 self-start space-y-2">
          {files.length > 1 && (
            <select className={input} value={view.fileId} onChange={(e) => setView({ fileId: e.target.value, page: 1 })}>
              {files.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.filename}
                </option>
              ))}
            </select>
          )}
          {viewFile && viewFile.pages.length > 0 ? (
            <>
              <div className="flex flex-wrap gap-1">
                {viewFile.pages.map((p) => {
                  const onActive = active && (active.fileId ?? files[0]?.id) === viewFile.id && active.data.pages.includes(p.page);
                  return (
                    <button
                      key={p.page}
                      type="button"
                      onClick={() => setView({ fileId: viewFile.id, page: p.page })}
                      className={`rounded px-2.5 py-1 text-sm border ${p.page === preview?.page ? "bg-neutral-900 text-white" : "bg-white"} ${onActive ? "ring-2 ring-amber-400" : ""}`}
                      title={onActive ? "The selected article is on this page" : undefined}
                    >
                      {p.page}
                    </button>
                  );
                })}
                {active && <span className="self-center text-xs text-neutral-500 ml-2">Highlighted: pages with “{active.data.title.slice(0, 40)}”</span>}
              </div>
              {preview && (
                <a href={preview.url} target="_blank" rel="noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview.url} alt={`Page ${preview.page}`} className="w-full rounded border bg-white shadow-sm" />
                </a>
              )}
            </>
          ) : (
            <p className="rounded border bg-white p-4 text-sm text-neutral-500">No page preview for this file (Word documents have none).</p>
          )}
        </div>

        {/* ---------- items ---------- */}
        <div className="space-y-4">
          {items.map((item, idx) => (
            <ItemCard
              key={item.id}
              item={item}
              index={idx}
              isFirst={idx === 0}
              isLast={idx === items.length - 1}
              active={item.id === activeId}
              file={fileById.get(item.fileId ?? "") ?? files[0]}
              editions={editions}
              categories={categories}
              writers={writers}
              customFields={customFields}
              saveState={saving[item.id]}
              flags={flagsFor(item.id)}
              onFlagsChange={mergeFlags}
              imagesHref={`/admin/import/${job.id}/images`}
              onSetImage={async (m) => {
                setItems((cur) => cur.map((i) => (i.id === item.id ? { ...i, data: { ...i.data, mediaId: m?.id ?? null, mediaUrl: m?.url ?? null, imageId: null } } : i)));
                try {
                  await setItemImage(item.id, m ? { id: m.id, url: m.url } : null);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
              busy={pending}
              onFocus={() => item.id !== activeId && focus(item)}
              onChange={(patch) => update(item.id, patch)}
              onMerge={() => structural(() => mergeIntoPrevious(item.id))}
              onSplit={() => structural(() => duplicateItem(item.id))}
              onDelete={() => confirm("Remove this item?") && structural(() => deleteItem(item.id))}
              onMove={(d) => structural(() => moveItem(item.id, d))}
              onAddAfter={() => structural(() => addItem(job.id, item.id))}
              onCreateCategory={async (name) => {
                const c = await createCategory(name);
                setCategories((cur) => (cur.some((x) => x.id === c.id) ? cur : [...cur, c]));
                return c.id;
              }}
            />
          ))}
          <button type="button" className="w-full rounded border border-dashed bg-white py-3 text-sm hover:bg-neutral-50" onClick={() => structural(() => addItem(job.id, null))}>
            + Add blank article
          </button>
        </div>
      </div>
    </div>
  );
}

function ItemCard(props: {
  item: ReviewItem;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  active: boolean;
  file: FileInfo | undefined;
  editions: Option[];
  categories: Option[];
  writers: Option[];
  customFields: CustomField[];
  saveState?: "saving" | "saved" | "error";
  flags: FlagView[];
  onFlagsChange: (flags: FlagView[]) => void;
  imagesHref: string;
  onSetImage: (m: { id: string; url: string } | null) => void;
  busy: boolean;
  onFocus: () => void;
  onChange: (patch: Partial<ParsedArticle>) => void;
  onMerge: () => void;
  onSplit: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onAddAfter: () => void;
  onCreateCategory: (name: string) => Promise<string>;
}) {
  const { item, file, onChange } = props;
  const d = item.data;
  const locked = Boolean(item.articleId);
  // Keep the raw byline text the manager typed; store it split into writers.
  const [byline, setByline] = useState(() => d.writers.join(" and "));
  const [newCat, setNewCat] = useState("");
  const [showBody, setShowBody] = useState(false);
  const writerMatches = d.writers.map((w) => matchWriter(w, props.writers.map((x) => ({ id: x.id, name: x.name ?? "" }))));
  const unmatchedSuggestions = d.suggestedCategories.filter(
    (s) => !props.categories.some((c) => (c.name ?? "").toLowerCase() === s.toLowerCase() && d.categoryIds.includes(c.id)),
  );
  void file;
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const citationsRef = useRef<HTMLTextAreaElement>(null);
  const openFlags = props.flags.filter((f) => !f.resolvedAt).length;
  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <label className="block">
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {el}
      {hint && <span className="block text-xs text-neutral-400 mt-0.5">{hint}</span>}
    </label>
  );

  return (
    <article
      onFocusCapture={props.onFocus}
      onClick={props.onFocus}
      className={`rounded-lg border bg-white ${props.active ? "ring-2 ring-amber-400" : ""} ${d.skip ? "opacity-60" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <span className="font-mono text-xs text-neutral-400">#{props.index + 1}</span>
        <span className="text-xs text-neutral-500">
          {d.pages.length ? `p. ${d.pages.join(", ")}` : ""} · {isProviderId(item.source) ? `AI (${PROVIDERS[item.source].label})` : item.source === "manual" ? "manual" : item.source === "pending" ? "not parsed" : "layout rules"}
          {props.file && props.file.filename && item.fileId && ` · ${props.file.filename}`}
        </span>
        {locked ? (
          <Link href={`/admin/articles/${item.articleId}`} className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">
            Draft created →
          </Link>
        ) : (
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={d.skip} onChange={(e) => onChange({ skip: e.target.checked })} /> Skip
          </label>
        )}
        <span className="text-xs text-neutral-400">{{ saving: "Saving…", saved: "Saved", error: "Save failed!" }[props.saveState ?? "saved"] ?? ""}</span>
        {openFlags > 0 && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">⚑ {openFlags}</span>}
        <div className="ml-auto flex gap-1 text-xs">
          <button type="button" disabled={props.busy || props.isFirst} onClick={() => props.onMove(-1)} className="rounded border px-1.5 disabled:opacity-30" title="Move up">↑</button>
          <button type="button" disabled={props.busy || props.isLast} onClick={() => props.onMove(1)} className="rounded border px-1.5 disabled:opacity-30" title="Move down">↓</button>
          {!locked && (
            <>
              <button type="button" disabled={props.busy || props.isFirst} onClick={props.onMerge} className="rounded border px-2 disabled:opacity-30" title="Append this item to the one above">
                Merge ↑
              </button>
              <button type="button" disabled={props.busy} onClick={props.onSplit} className="rounded border px-2" title="Duplicate, then trim each body">
                Split
              </button>
              <button type="button" disabled={props.busy} onClick={props.onDelete} className="rounded border px-2 text-red-700">
                Remove
              </button>
            </>
          )}
          <button type="button" disabled={props.busy} onClick={props.onAddAfter} className="rounded border px-2" title="Add a blank article below">
            + Below
          </button>
        </div>
      </header>

      {props.flags.length > 0 && (
        <div className="px-4 pt-3">
          <FlagList
            compact
            flags={props.flags}
            onChange={props.onFlagsChange}
            target={{ kind: "textarea", get: (field) => (field === "citations" ? citationsRef.current : bodyRef.current) }}
          />
        </div>
      )}
      <fieldset disabled={locked} className="space-y-3 p-4">
        {d.warnings.length > 0 && (
          <ul className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 list-disc list-inside">
            {d.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {field("Title", <input className={`${input} text-base font-semibold`} value={d.title} onChange={(e) => onChange({ title: e.target.value })} />)}
        {field("Subtitle", <input className={input} value={d.subtitle} onChange={(e) => onChange({ subtitle: e.target.value })} />)}
        <div>
          {field(
            "Writers",
            <input
              className={input}
              value={byline}
              placeholder="Katie Liang ‘27 and Leslie Rosoff ‘27"
              onChange={(e) => {
                setByline(e.target.value);
                onChange({ writers: splitWriters(e.target.value) });
              }}
            />,
            "Separate names with “and” or commas. Class years are dropped from the stored name.",
          )}
          <div className="mt-1 flex flex-wrap gap-1">
            {writerMatches.map((m, i) => (
              <span
                key={`${m.raw}-${i}`}
                className={`rounded px-2 py-0.5 text-xs ${m.writer ? "bg-blue-50 text-blue-800" : "bg-neutral-100 text-neutral-700"}`}
                title={m.writer ? `Matches existing writer “${m.writer.name}”${m.how === "fuzzy" ? " (close spelling)" : ""}` : "A new writer will be created"}
              >
                {m.writer ? m.writer.name : m.name} · {m.writer ? (m.how === "fuzzy" ? "existing (close match)" : "existing") : "new"}
                {m.title ? ` · ${m.title}` : ""}
              </span>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {field(
            "Edition",
            <select className={input} value={d.editionId ?? ""} onChange={(e) => onChange({ editionId: e.target.value || null })}>
              <option value="">None</option>
              {props.editions.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>,
          )}
          <div>
            <span className="text-xs font-medium text-neutral-600">Categories</span>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 rounded border p-2 max-h-32 overflow-auto">
              {props.categories.map((c) => (
                <label key={c.id} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={d.categoryIds.includes(c.id)}
                    onChange={(e) => onChange({ categoryIds: e.target.checked ? [...d.categoryIds, c.id] : d.categoryIds.filter((x) => x !== c.id) })}
                  />
                  {c.name}
                </label>
              ))}
              {props.categories.length === 0 && <span className="text-xs text-neutral-400">No categories yet</span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {unmatchedSuggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="rounded border border-dashed px-2 py-0.5 text-xs hover:bg-neutral-50"
                  onClick={async () => {
                    const id = await props.onCreateCategory(s);
                    onChange({ categoryIds: [...new Set([...d.categoryIds, id])] });
                  }}
                  title="Suggested by the parser"
                >
                  + {s}
                </button>
              ))}
              <input className="rounded border px-2 py-0.5 text-xs w-28" placeholder="New category" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
              <button
                type="button"
                disabled={!newCat.trim()}
                className="rounded border px-2 py-0.5 text-xs disabled:opacity-40"
                onClick={async () => {
                  const id = await props.onCreateCategory(newCat);
                  setNewCat("");
                  onChange({ categoryIds: [...new Set([...d.categoryIds, id])] });
                }}
              >
                Add
              </button>
            </div>
          </div>
        </div>

        {/* photo: chosen by the manager (upload here, or send one from the PDF image tool) */}
        <div>
          <span className="text-xs font-medium text-neutral-600">Photo</span>
          <div className="mt-1 flex flex-wrap items-start gap-4">
            <ImageUpload
              label="Upload photo"
              value={d.mediaId && d.mediaUrl ? { id: d.mediaId, url: d.mediaUrl } : null}
              onChange={(m) => props.onSetImage(m ? { id: m.id, url: m.url } : null)}
            />
            <Link href={props.imagesHref} className="self-center text-sm underline text-neutral-700">
              Pick from the PDF&apos;s images →
            </Link>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          {field("Caption", <textarea rows={2} className={input} value={d.imageCaption} onChange={(e) => onChange({ imageCaption: e.target.value })} />)}
          {field("Attribution", <input className={input} value={d.imageAttribution} onChange={(e) => onChange({ imageAttribution: e.target.value })} />)}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-600">
              Body <span className="font-normal text-neutral-400">({d.body.split(/\n\s*\n/).filter(Boolean).length} paragraphs · {d.body.split(/\s+/).filter(Boolean).length} words)</span>
            </span>
            <button type="button" className="text-xs underline" onClick={() => setShowBody(!showBody)}>
              {showBody ? "Shrink" : "Expand"}
            </button>
          </div>
          <textarea
            ref={bodyRef}
            rows={showBody ? 30 : 10}
            className={`${input} font-serif leading-relaxed`}
            value={d.body}
            onChange={(e) => onChange({ body: e.target.value })}
          />
          <span className="text-xs text-neutral-400">Leave a blank line between paragraphs.</span>
        </div>
        {field("Citations", <textarea ref={citationsRef} rows={3} className={input} value={d.citations} onChange={(e) => onChange({ citations: e.target.value })} />)}

        {props.customFields.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {props.customFields.map((f) => {
              const v = d.customValues[f.key];
              const set = (val: unknown) => onChange({ customValues: { ...d.customValues, [f.key]: val } });
              if (f.type === "IMAGE" || f.type === "RICHTEXT")
                return <p key={f.key} className="text-xs text-neutral-500">{f.label}: edit in the article editor after creating the draft.</p>;
              return (
                <div key={f.key}>
                  {field(
                    f.label,
                    f.type === "LONGTEXT" ? (
                      <textarea rows={3} className={input} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <input
                        className={input}
                        type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : f.type === "URL" ? "url" : "text"}
                        value={String(v ?? "")}
                        onChange={(e) => set(f.type === "NUMBER" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
                      />
                    ),
                    f.helpText || undefined,
                  )}
                </div>
              );
            })}
          </div>
        )}
      </fieldset>
    </article>
  );
}
