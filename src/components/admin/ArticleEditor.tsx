"use client";
import { ownDesignId } from "@/lib/homepage/designs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { JSONContent } from "@tiptap/core";
import { saveArticleAction, deleteArticleAction } from "@/app/admin/(panel)/articles/actions";
import type { WriterOption } from "@/app/admin/(panel)/writers/actions";
import type { EditionOption } from "@/app/admin/(panel)/editions/actions";
import type { FieldType } from "@/generated/prisma/enums";
import { slugify } from "@/lib/slug";
import { ImageUpload, type UploadedMedia } from "./ImageUpload";
import { RichTextEditor } from "./RichTextEditor";
import { CategoryPicker, EditionPicker, WriterPicker, type CatOpt } from "./Pickers";
import { articlePath } from "@/lib/urls";
import { ConfirmButton } from "./ConfirmButton";
import { Flash, StatusPill, btnPrimary, btnSecondary, card, inputCls } from "./ui";

export type EditorField = {
  key: string;
  label: string;
  type: FieldType;
  builtIn: boolean;
  required: boolean;
  helpText: string;
};

export type EditorArticle = {
  id?: string;
  title: string;
  subtitle: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED";
  /** Publication day, "YYYY-MM-DD" */
  publishedAt: string | null;
  showDate: boolean;
  editionId: string | null;
  image: UploadedMedia | null;
  imageCaption: string;
  imageAttribution: string;
  body: JSONContent | null;
  citations: JSONContent | null;
  embedHtml: string;
  writerIds: string[];
  categoryIds: string[];
  customValues: Record<string, unknown>;
  /** Media rows for custom IMAGE fields, keyed by field key (for previews). */
  customImages: Record<string, UploadedMedia | null>;
};

type Edition = EditionOption & { sortOrder: number };

/**
 * The article form. Fields are rendered in FieldDefinition sortOrder; each
 * type gets its own input. Saves go through saveArticleAction → saveArticle().
 */
export function ArticleEditor({
  initial,
  fields,
  writers: initialWriters,
  categories: initialCategories,
  editions: initialEditions,
}: {
  initial: EditorArticle;
  fields: EditorField[];
  writers: WriterOption[];
  categories: CatOpt[];
  editions: Edition[];
}) {
  const router = useRouter();
  const [a, setA] = useState<EditorArticle>(initial);
  const [writers, setWriters] = useState(initialWriters);
  const [categories, setCategories] = useState(initialCategories);
  const [editions, setEditions] = useState(initialEditions);
  // Public URL, updated live as the edition / primary category change:
  // /fall-2026/article/<slug>, /fall-2026/game/<slug>, or /article/<slug>.
  const publicUrl = articlePath({
    slug: a.slug,
    editionSlug: editions.find((e) => e.id === a.editionId)?.slug ?? null,
    isGame: categories.find((c) => c.id === a.categoryIds[0])?.type === "GAMES",
  });
  const [slugTouched, setSlugTouched] = useState(!!initial.id);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);
  const [pending, start] = useTransition();
  const isNew = !initial.id;
  const dateRef = useRef<HTMLInputElement>(null);

  // Warn before closing/reloading the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // older browsers need this to show the prompt
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  function set<K extends keyof EditorArticle>(key: K, value: EditorArticle[K]) {
    setA((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "title" && !slugTouched) next.slug = slugify(String(value));
      return next;
    });
    setDirty(true);
  }
  function setCustom(key: string, value: unknown) {
    setA((prev) => ({ ...prev, customValues: { ...prev.customValues, [key]: value } }));
    setDirty(true);
  }

  const isGames = a.categoryIds.some((id) => categories.find((c) => c.id === id)?.type === "GAMES");
  const embedVisible = isGames || !!a.embedHtml.trim() || showEmbed;

  function save(status: "DRAFT" | "PUBLISHED") {
    // A half-typed date reads as blank, so catch it here instead of losing it.
    if (dateRef.current?.validity.badInput) {
      setErrors({ publishedAt: "Finish typing the date, or clear it" });
      setMsg({ ok: false, text: "Please fix the publication date." });
      return;
    }
    start(async () => {
      setMsg(null);
      const r = await saveArticleAction({
        id: a.id,
        title: a.title,
        subtitle: a.subtitle,
        slug: a.slug,
        status,
        publishedAt: a.publishedAt,
        showDate: a.showDate,
        editionId: a.editionId,
        imageId: a.image?.id ?? null,
        imageCaption: a.imageCaption,
        imageAttribution: a.imageAttribution,
        body: a.body,
        citations: a.citations,
        embedHtml: a.embedHtml,
        writerIds: a.writerIds,
        categoryIds: a.categoryIds,
        customValues: a.customValues,
      });
      if (!r.ok) {
        setErrors(r.errors);
        setMsg({ ok: false, text: r.message });
        return;
      }
      setErrors({});
      setDirty(false);
      setA((prev) => ({ ...prev, id: r.article.id, slug: r.article.slug, status: r.article.status, publishedAt: r.article.publishedAt }));
      setSlugTouched(true);
      const verb =
        status === "PUBLISHED" ? (a.status === "PUBLISHED" ? "Saved." : "Published!") : a.status === "PUBLISHED" ? "Unpublished — now a draft." : "Draft saved.";
      setMsg({ ok: true, text: verb });
      if (r.created) router.replace(`/admin/articles/${r.article.id}`);
      else router.refresh();
    });
  }

  function remove() {
    if (!a.id) return;
    start(async () => {
      const r = await deleteArticleAction(a.id!);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setDirty(false);
      router.push("/admin/articles");
    });
  }

  function renderInput(f: EditorField) {
    const invalid = !!errors[f.key];
    const cls = `${inputCls} ${invalid ? "border-red-400" : ""}`;
    if (f.builtIn) {
      switch (f.key) {
        case "title":
          return <input id={f.key} value={a.title} onChange={(e) => set("title", e.target.value)} className={`${cls} text-lg font-semibold`} />;
        case "subtitle":
          return <input id={f.key} value={a.subtitle} onChange={(e) => set("subtitle", e.target.value)} className={cls} />;
        case "imageCaption":
          return <textarea id={f.key} rows={2} value={a.imageCaption} onChange={(e) => set("imageCaption", e.target.value)} className={cls} />;
        case "imageAttribution":
          return <input id={f.key} value={a.imageAttribution} onChange={(e) => set("imageAttribution", e.target.value)} className={cls} />;
        case "writers":
          return <WriterPicker writers={writers} setWriters={setWriters} value={a.writerIds} onChange={(v) => set("writerIds", v)} invalid={invalid} />;
        case "categories":
          return (
            <CategoryPicker
              categories={categories}
              setCategories={setCategories}
              value={a.categoryIds}
              onChange={(v) => set("categoryIds", v)}
              invalid={invalid}
            />
          );
        case "edition":
          return <EditionPicker editions={editions} setEditions={setEditions} value={a.editionId} onChange={(v) => set("editionId", v)} invalid={invalid} />;
        case "image":
          return <ImageUpload value={a.image} onChange={(m) => set("image", m)} />;
        case "body":
          return <RichTextEditor id={f.key} value={a.body} onChange={(d) => set("body", d)} minHeight="20rem" />;
        case "citations":
          return <RichTextEditor id={f.key} value={a.citations} onChange={(d) => set("citations", d)} minHeight="6rem" />;
        case "embedHtml":
          return (
            <div className="space-y-1">
              <textarea
                id={f.key}
                rows={6}
                value={a.embedHtml}
                onChange={(e) => set("embedHtml", e.target.value)}
                spellCheck={false}
                className={`${cls} font-mono text-xs`}
                placeholder="<iframe src=…></iframe>"
              />
              <p className="text-xs text-neutral-500">
                This HTML is shown inside a sandboxed frame on the article page, so it can&apos;t affect the rest of the site.
              </p>
            </div>
          );
      }
      return <p className="text-sm text-neutral-500">(No editor for built-in field “{f.key}”.)</p>;
    }

    const v = a.customValues[f.key];
    switch (f.type) {
      case "LONGTEXT":
        return <textarea id={f.key} rows={4} value={String(v ?? "")} onChange={(e) => setCustom(f.key, e.target.value)} className={cls} />;
      case "URL":
        return (
          <input id={f.key} type="url" placeholder="https://" value={String(v ?? "")} onChange={(e) => setCustom(f.key, e.target.value)} className={cls} />
        );
      case "NUMBER":
        return (
          <input
            id={f.key}
            type="number"
            step="any"
            value={v === undefined || v === null ? "" : String(v)}
            onChange={(e) => setCustom(f.key, e.target.value)}
            className={`${cls} max-w-xs`}
          />
        );
      case "DATE":
        return <input id={f.key} type="date" value={String(v ?? "")} onChange={(e) => setCustom(f.key, e.target.value)} className={`${cls} max-w-xs`} />;
      case "RICHTEXT":
        return <RichTextEditor id={f.key} value={(v as JSONContent) ?? null} onChange={(d) => setCustom(f.key, d)} minHeight="6rem" />;
      case "IMAGE":
        return (
          <ImageUpload
            value={a.customImages[f.key] ?? null}
            onChange={(m) => {
              setA((prev) => ({ ...prev, customImages: { ...prev.customImages, [f.key]: m } }));
              setCustom(f.key, m?.id ?? null);
            }}
          />
        );
      default:
        return <input id={f.key} value={String(v ?? "")} onChange={(e) => setCustom(f.key, e.target.value)} className={cls} />;
    }
  }

  const published = a.status === "PUBLISHED";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(a.status);
      }}
      className="mx-auto max-w-6xl"
    >
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Link href="/admin/articles" className="text-sm text-neutral-500 hover:underline">
          ← Articles
        </Link>
        <h1 className="text-2xl font-semibold">{isNew ? "New article" : "Edit article"}</h1>
        <StatusPill status={a.status} />
        {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-5">
          {fields.map((f) => {
            if (f.key === "embedHtml" && !embedVisible) {
              return (
                <button key={f.key} type="button" onClick={() => setShowEmbed(true)} className="text-sm text-blue-700 hover:underline">
                  + Show embed field
                </button>
              );
            }
            return (
              <div key={f.key} className={`${card} p-4`}>
                <label htmlFor={f.key} className="mb-1 block text-sm font-medium">
                  {f.label}
                  {f.required && <span className="ml-0.5 text-red-600" title="Required to publish">*</span>}
                </label>
                {f.helpText && <p className="mb-2 text-xs text-neutral-500">{f.helpText}</p>}
                {renderInput(f)}
                {errors[f.key] && <p className="mt-1 text-sm text-red-600">{errors[f.key]}</p>}
              </div>
            );
          })}
        </div>

        {/* Sidebar: on large screens it sticks while you scroll the form */}
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className={`${card} space-y-3 p-4`}>
            <Flash msg={msg} />
            <div className="flex flex-col gap-2">
              {published ? (
                <>
                  <button type="button" disabled={pending} onClick={() => save("PUBLISHED")} className={btnPrimary}>
                    {pending ? "Saving…" : "Save changes"}
                  </button>
                  <button type="button" disabled={pending} onClick={() => save("DRAFT")} className={btnSecondary}>
                    Unpublish
                  </button>
                </>
              ) : (
                <>
                  <button type="button" disabled={pending} onClick={() => save("PUBLISHED")} className={btnPrimary}>
                    {pending ? "Saving…" : "Publish"}
                  </button>
                  <button type="button" disabled={pending} onClick={() => save("DRAFT")} className={btnSecondary}>
                    Save as draft
                  </button>
                </>
              )}
            </div>
            {published && a.id && (
              <a href={publicUrl} target="_blank" className="block text-sm text-blue-700 hover:underline">
                View on site ↗
              </a>
            )}
            {a.id && (
              // In a new tab, so unsaved changes here aren't lost.
              <a href={`/admin/homepage?design=${ownDesignId("article", a.id)}`} target="_blank" className="block text-sm text-blue-700 hover:underline">
                Design this page ↗
              </a>
            )}
            <p className="text-xs text-neutral-500">
              <span className="text-red-600">*</span> fields are required to publish; drafts can be saved without them.
            </p>
          </div>

          <div className={`${card} space-y-2 p-4`}>
            <label htmlFor="publishedAt" className="block text-sm font-medium">
              Publication date
            </label>
            <input
              ref={dateRef}
              id="publishedAt"
              type="date"
              value={a.publishedAt ?? ""}
              onChange={(e) => set("publishedAt", e.target.value || null)}
              className={`${inputCls} ${errors.publishedAt ? "border-red-400" : ""}`}
            />
            {errors.publishedAt && <p className="text-sm text-red-600">{errors.publishedAt}</p>}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={a.showDate} onChange={(e) => set("showDate", e.target.checked)} />
              Show the date on the article
            </label>
            <p className="text-xs text-neutral-500">
              {published ? "If you clear it, today's date is used. " : "Leave it blank to use the day it's published. "}
              Even when hidden, the date sets the order: within an edition, newest comes first.
            </p>
            <p className="text-xs text-neutral-500">A future date doesn&apos;t schedule or hide the article. It goes live as soon as you publish.</p>
          </div>

          <div className={`${card} p-4`}>
            <label htmlFor="slug" className="mb-1 block text-sm font-medium">
              URL slug
            </label>
            <div className="flex items-center gap-1 text-sm">
              <span className="text-neutral-400 whitespace-nowrap">{publicUrl.slice(0, publicUrl.length - a.slug.length)}</span>
              <input
                id="slug"
                value={a.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set("slug", e.target.value);
                }}
                className={`${inputCls} ${errors.slug ? "border-red-400" : ""}`}
              />
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              {isNew ? "Filled in from the title. " : ""}A number is added automatically if another article uses it.
            </p>
            {errors.slug && <p className="mt-1 text-sm text-red-600">{errors.slug}</p>}
          </div>

          {a.id && (
            <div className={`${card} p-4 text-sm`}>
              <p className="mb-2 font-medium">Download this article</p>
              <div className="flex flex-wrap gap-2">
                {[
                  ["pdf", "PDF"],
                  ["rtf", "RTF (Word)"],
                  ["txt", "Plain text"],
                  ["json", "JSON"],
                ].map(([format, label]) => (
                  <a key={format} href={`/api/admin/export/article/${a.id}?format=${format}`} download className="rounded border px-2 py-1 hover:bg-neutral-50">
                    {label}
                  </a>
                ))}
              </div>
              {dirty && <p className="mt-2 text-xs text-amber-700">Save first: downloads don&apos;t include unsaved changes.</p>}
            </div>
          )}

          {a.id && (
            <div className={`${card} p-4`}>
              <ConfirmButton pending={pending} question="Delete this article permanently?" onConfirm={remove}>
                Delete article
              </ConfirmButton>
            </div>
          )}
        </aside>
      </div>
    </form>
  );
}
