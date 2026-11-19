"use client";
import { useId, useMemo, useState, useTransition } from "react";
import { createWriterAction, type WriterOption } from "@/app/admin/(panel)/writers/actions";
import { createCategoryAction } from "@/app/admin/(panel)/categories/actions";
import { createEditionAction, type EditionOption } from "@/app/admin/(panel)/editions/actions";
import { SEASONS, seasonLabel, editionSortKey } from "@/lib/editions";
import type { Season } from "@/generated/prisma/enums";
import { inputCls } from "./ui";

export type PickOption = { id: string; label: string };

/**
 * Ordered multi-select: a type-ahead combobox to add items, plus the chosen
 * items as a list that can be reordered (↑/↓) or removed. If the typed text
 * matches nothing exactly, offers "Create 'X'" via onCreate.
 */
export function OrderedPicker({
  options,
  value,
  onChange,
  onCreate,
  createNoun,
  placeholder,
  badge,
  invalid,
}: {
  options: PickOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  onCreate?: (text: string) => Promise<{ ok: true; option: PickOption } | { ok: false; message: string }>;
  createNoun: string;
  placeholder: string;
  /** Label shown on the item at index i (e.g. "Primary" for 0). */
  badge?: (index: number) => string | null;
  invalid?: boolean;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);

  const q = text.trim().toLowerCase();
  const matches = options.filter((o) => !value.includes(o.id) && (!q || o.label.toLowerCase().includes(q))).slice(0, 12);
  const exact = options.some((o) => o.label.toLowerCase() === q);
  const canCreate = !!onCreate && !!q && !exact;
  const total = matches.length + (canCreate ? 1 : 0);

  function add(id: string) {
    onChange([...value, id]);
    setText("");
    setHi(0);
  }
  function create() {
    if (!onCreate) return;
    const name = text.trim();
    start(async () => {
      setError(null);
      const r = await onCreate(name);
      if (r.ok) add(r.option.id);
      else setError(r.message);
    });
  }
  function choose(i: number) {
    if (i < matches.length) add(matches[i].id);
    else if (canCreate) create();
  }
  function move(i: number, d: -1 | 1) {
    const next = [...value];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ol className="divide-y rounded border bg-white">
          {value.map((id, i) => (
            <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <span className="w-5 text-neutral-400">{i + 1}.</span>
              <span className="flex-1">{byId.get(id)?.label ?? "(missing)"}</span>
              {badge?.(i) && <span className="rounded bg-neutral-900 px-1.5 py-0.5 text-xs text-white">{badge(i)}</span>}
              <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="px-1 disabled:opacity-20">
                ↑
              </button>
              <button
                type="button"
                aria-label="Move down"
                disabled={i === value.length - 1}
                onClick={() => move(i, 1)}
                className="px-1 disabled:opacity-20"
              >
                ↓
              </button>
              <button type="button" aria-label="Remove" onClick={() => onChange(value.filter((v) => v !== id))} className="px-1 text-red-600">
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="relative">
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setHi(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHi((h) => Math.min(h + 1, total - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHi((h) => Math.max(h - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault(); // don't submit the surrounding form
              if (total) choose(Math.min(hi, total - 1));
            } else if (e.key === "Escape") setOpen(false);
          }}
          className={`${inputCls} ${invalid ? "border-red-400" : ""}`}
        />
        {open && total > 0 && (
          <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border bg-white py-1 text-sm shadow-lg">
            {matches.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={hi === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                onMouseEnter={() => setHi(i)}
                className={`cursor-pointer px-3 py-1.5 ${hi === i ? "bg-neutral-100" : ""}`}
              >
                {o.label}
              </li>
            ))}
            {canCreate && (
              <li
                role="option"
                aria-selected={hi === matches.length}
                onMouseDown={(e) => e.preventDefault()}
                onClick={create}
                onMouseEnter={() => setHi(matches.length)}
                className={`cursor-pointer border-t px-3 py-1.5 text-blue-700 ${hi === matches.length ? "bg-neutral-100" : ""}`}
              >
                {pending ? "Creating…" : `+ Create ${createNoun} “${text.trim()}”`}
              </li>
            )}
          </ul>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function WriterPicker({
  writers,
  setWriters,
  value,
  onChange,
  invalid,
}: {
  writers: WriterOption[];
  setWriters: (fn: (w: WriterOption[]) => WriterOption[]) => void;
  value: string[];
  onChange: (ids: string[]) => void;
  invalid?: boolean;
}) {
  return (
    <OrderedPicker
      options={writers.map((w) => ({ id: w.id, label: w.name }))}
      value={value}
      onChange={onChange}
      createNoun="writer"
      placeholder="Type a writer's name…"
      invalid={invalid}
      onCreate={async (name) => {
        const r = await createWriterAction(name);
        if (!r.ok || !r.data) return { ok: false, message: r.ok ? "Failed" : r.message };
        const w = r.data;
        setWriters((ws) => [...ws, w]);
        return { ok: true, option: { id: w.id, label: w.name } };
      }}
    />
  );
}

export type CatOpt = { id: string; name: string; path: string; parentId: string | null; type: "STANDARD" | "GAMES" };

export function CategoryPicker({
  categories,
  setCategories,
  value,
  onChange,
  invalid,
}: {
  categories: CatOpt[];
  setCategories: (fn: (c: CatOpt[]) => CatOpt[]) => void;
  value: string[];
  onChange: (ids: string[]) => void;
  invalid?: boolean;
}) {
  return (
    <OrderedPicker
      options={categories.map((c) => ({ id: c.id, label: c.path }))}
      value={value}
      onChange={onChange}
      createNoun="category"
      placeholder="Type to find a category… (use “Parent › Child” to create a subcategory)"
      badge={(i) => (i === 0 ? "Primary" : null)}
      invalid={invalid}
      onCreate={async (text) => {
        // "News › Science" creates Science under an existing top-level "News".
        const [a, b] = text.split(/\s*[›>]\s*/);
        let parentId: string | null = null;
        let name = text;
        if (b) {
          const parent = categories.find((c) => !c.parentId && c.name.toLowerCase() === a.toLowerCase());
          if (!parent) return { ok: false, message: `No top-level category named “${a}”.` };
          parentId = parent.id;
          name = b;
        }
        const r = await createCategoryAction({ name, parentId });
        if (!r.ok || !r.data) return { ok: false, message: r.ok ? "Failed" : r.message };
        const parent = categories.find((c) => c.id === parentId);
        const c: CatOpt = { ...r.data, path: parent ? `${parent.name} › ${r.data.name}` : r.data.name };
        setCategories((cs) => [...cs, c]);
        return { ok: true, option: { id: c.id, label: c.path } };
      }}
    />
  );
}

export function EditionPicker({
  editions,
  setEditions,
  value,
  onChange,
  invalid,
}: {
  editions: (EditionOption & { sortOrder: number })[];
  setEditions: (fn: (e: (EditionOption & { sortOrder: number })[]) => (EditionOption & { sortOrder: number })[]) => void;
  value: string | null;
  onChange: (id: string | null) => void;
  invalid?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [season, setSeason] = useState<Season>("FALL");
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function create() {
    start(async () => {
      setError(null);
      const r = await createEditionAction({ season, year });
      if (!r.ok || !r.data) return setError(r.ok ? "Failed" : r.message);
      const e = { ...r.data, sortOrder: editionSortKey(season, year) };
      setEditions((es) => [...es, e].sort((x, y) => y.sortOrder - x.sortOrder));
      onChange(e.id);
      setAdding(false);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <select
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          className={`${inputCls} max-w-xs ${invalid ? "border-red-400" : ""}`}
        >
          <option value="">(No edition)</option>
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="text-sm text-blue-700 hover:underline">
            + New edition
          </button>
        )}
      </div>
      {adding && (
        <div className="flex flex-wrap items-center gap-2 rounded border bg-neutral-50 p-2 text-sm">
          <select value={season} onChange={(e) => setSeason(e.target.value as Season)} className="rounded border px-2 py-1">
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {seasonLabel(s)}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1"
            aria-label="Year"
          />
          <button type="button" disabled={pending} onClick={create} className="rounded bg-neutral-900 px-3 py-1 text-white disabled:opacity-50">
            {pending ? "Creating…" : "Create"}
          </button>
          <button type="button" onClick={() => setAdding(false)} className="text-neutral-600 hover:underline">
            Cancel
          </button>
          {error && <span className="w-full text-red-600">{error}</span>}
        </div>
      )}
    </div>
  );
}
