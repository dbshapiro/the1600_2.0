"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  createCategoryAction,
  deleteCategoryAction,
  saveCategoryTreeAction,
  updateCategoryAction,
} from "@/app/admin/(panel)/categories/actions";
import { slugify } from "@/lib/slug";
import { SortableRow, useDragSensors } from "./SortableRow";
import { ConfirmButton } from "./ConfirmButton";
import { DownloadIcon, OutdentIcon, PencilIcon, Tip, TrashIcon, iconBtnDanger, iconBtnNeutral } from "./icons";
import { MergeBar } from "./MergeBar";
import { MergeDialog } from "./MergeDialog";
import { Flash, btnPrimary, btnSecondary, card, inputCls } from "./ui";

export type CategoryNode = {
  id: string;
  name: string;
  slug: string;
  description: string;
  type: "STANDARD" | "GAMES";
  showInNav: boolean;
  parentId: string | null;
  count: number;
};

type Msg = { ok: boolean; text: string } | null;

/**
 * Two-level category tree. Order is kept as one flat array; siblings' relative
 * order in that array is their display order. Dragging a row onto a row with a
 * different parent moves it under that parent (nest / un-nest by drag); the
 * "Parent" select in the edit form and the "Move to top level" button do the same explicitly.
 */
export function CategoryTree({ initial }: { initial: CategoryNode[] }) {
  const router = useRouter();
  const [nodes, setNodes] = useState(initial);
  // When router.refresh() brings new server data, adopt it (React's
  // "adjust state when a prop changes" pattern — no effect needed).
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setNodes(initial);
  }
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const sensors = useDragSensors();
  const [tickedIds, setTickedIds] = useState<string[]>([]);
  const [merging, setMerging] = useState<string[] | null>(null); // the merge dialog is open for these
  const ticked = nodes.filter((n) => tickedIds.includes(n.id)); // drops any that no longer exist

  const top = nodes.filter((n) => !n.parentId);
  const kids = (id: string) => nodes.filter((n) => n.parentId === id);
  const hasKids = (id: string) => nodes.some((n) => n.parentId === id);

  function persist(next: CategoryNode[], prev: CategoryNode[]) {
    setNodes(next);
    start(async () => {
      // flatten as parent, then its children
      const flat = next.filter((n) => !n.parentId).flatMap((p) => [p, ...next.filter((c) => c.parentId === p.id)]);
      const r = await saveCategoryTreeAction(flat.map((n) => ({ id: n.id, parentId: n.parentId })));
      setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Saved") : r.message });
      if (!r.ok) setNodes(prev);
    });
  }

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = nodes.findIndex((n) => n.id === active.id);
    const to = nodes.findIndex((n) => n.id === over.id);
    const a = nodes[from];
    const o = nodes[to];
    if (a.parentId === o.parentId) return persist(arrayMove(nodes, from, to), nodes);
    // Different level → move `a` next to `o`, adopting o's parent.
    if (o.parentId && hasKids(a.id)) {
      return setMsg({ ok: false, text: `“${a.name}” has subcategories, so it can't become a subcategory itself.` });
    }
    if (o.parentId === a.id) return;
    const without = nodes.filter((n) => n.id !== a.id);
    const at = without.findIndex((n) => n.id === o.id);
    const next = [...without.slice(0, at), { ...a, parentId: o.parentId }, ...without.slice(at)];
    persist(next, nodes);
  }

  function makeTopLevel(n: CategoryNode) {
    const without = nodes.filter((x) => x.id !== n.id);
    persist([...without, { ...n, parentId: null }], nodes);
  }

  const done = (r: { ok: boolean; message?: string }) => {
    setMsg({ ok: r.ok, text: r.message ?? (r.ok ? "Saved" : "Error") });
    if (r.ok) router.refresh();
  };

  const row = (n: CategoryNode, handle: React.ReactNode) => (
    <CategoryRow
      node={n}
      handle={handle}
      parents={top.filter((t) => t.id !== n.id)}
      all={nodes}
      canNest={!hasKids(n.id)}
      onMakeTopLevel={n.parentId ? () => makeTopLevel(n) : undefined}
      onDone={done}
      ticked={tickedIds.includes(n.id)}
      onTick={() => setTickedIds((t) => (t.includes(n.id) ? t.filter((x) => x !== n.id) : [...t, n.id]))}
    />
  );

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <NewCategory parents={top} onDone={done} />
      <MergeBar
        plural="categories"
        hint="Two categories that should be one? Tick them, then merge."
        ticked={ticked}
        onMerge={() => setMerging(ticked.map((n) => n.id))}
        onClear={() => setTickedIds([])}
      />
      <DndContext id="categories-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <div className={`${card} divide-y`}>
          <SortableContext items={top.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            {top.map((t) => (
              <SortableRow key={t.id} id={t.id} className="bg-white">
                {(handle) => (
                  <div>
                    {row(t, handle)}
                    {kids(t.id).length > 0 && (
                      <SortableContext items={kids(t.id).map((k) => k.id)} strategy={verticalListSortingStrategy}>
                        <div className="ml-8 border-l">
                          {kids(t.id).map((k) => (
                            <SortableRow key={k.id} id={k.id} className="border-t bg-white">
                              {(h) => row(k, h)}
                            </SortableRow>
                          ))}
                        </div>
                      </SortableContext>
                    )}
                  </div>
                )}
              </SortableRow>
            ))}
          </SortableContext>
          {!top.length && <p className="p-6 text-center text-sm text-neutral-500">No categories yet.</p>}
        </div>
      </DndContext>
      {pending && <p className="text-sm text-neutral-500">Saving…</p>}
      {merging && (
        <MergeDialog
          kind="category"
          ids={merging}
          onClose={(stale) => {
            setMerging(null);
            if (stale) router.refresh();
          }}
          onMerged={(text) => {
            setTickedIds([]);
            done({ ok: true, message: text });
            window.scrollTo({ top: 0 }); // the message is at the top
          }}
        />
      )}
    </div>
  );
}

function CategoryRow({
  node,
  handle,
  parents,
  all,
  canNest,
  onMakeTopLevel,
  onDone,
  ticked,
  onTick,
}: {
  node: CategoryNode;
  handle: React.ReactNode;
  parents: CategoryNode[];
  all: CategoryNode[];
  canNest: boolean;
  onMakeTopLevel?: () => void;
  onDone: (r: { ok: boolean; message?: string }) => void;
  ticked: boolean;
  onTick: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const closeOnOk = (r: { ok: boolean; message?: string }) => {
    onDone(r);
    if (r.ok) setEditing(false);
  };
  return (
    <div className={`px-3 py-2 ${ticked ? "bg-neutral-100" : ""}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {handle}
        <label className="-m-1 cursor-pointer p-1">
          <input type="checkbox" className="block" aria-label={`Tick ${node.name} to merge`} checked={ticked} onChange={onTick} />
        </label>
        <span className="font-medium">{node.name}</span>
        <code className="text-xs text-neutral-500">/{node.slug}</code>
        {node.type === "GAMES" && <span className="rounded bg-purple-50 px-1.5 py-0.5 text-xs text-purple-700">Games</span>}
        {!node.showInNav && <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">Not in menu</span>}
        <a href={`/admin/articles?category=${node.id}`} className="text-xs text-neutral-500 hover:underline">
          {node.count} article{node.count === 1 ? "" : "s"}
        </a>
        {/* Kept to the right, so the icons line up down the list even on rows without the first one. */}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {onMakeTopLevel && (
            <button type="button" onClick={onMakeTopLevel} aria-label={`Move ${node.name} to top level`} className={iconBtnNeutral}>
              <OutdentIcon />
              <Tip>Move to top level</Tip>
            </button>
          )}
          <Link href={`/admin/export?category=${node.id}`} aria-label={`Export ${node.name}`} className={iconBtnNeutral}>
            <DownloadIcon />
            <Tip>Export</Tip>
          </Link>
          <button type="button" onClick={() => setEditing(!editing)} aria-label={`Edit ${node.name}`} className={iconBtnNeutral}>
            <PencilIcon />
            <Tip>Edit</Tip>
          </button>
          <ConfirmButton
            pending={pending}
            label={`Delete ${node.name}`}
            className={iconBtnDanger}
            question={
              <>
                Delete “{node.name}”? {node.count} article{node.count === 1 ? "" : "s"} will lose this category
                {all.some((c) => c.parentId === node.id) ? "; its subcategories become top-level" : ""}.
              </>
            }
            onConfirm={() => start(async () => onDone(await deleteCategoryAction(node.id)))}
          >
            <TrashIcon />
            <Tip>Delete</Tip>
          </ConfirmButton>
        </span>
      </div>
      {editing && <CategoryForm node={node} parents={canNest ? parents : []} onDone={closeOnOk} />}
    </div>
  );
}

type FormState = { name: string; slug: string; description: string; type: "STANDARD" | "GAMES"; showInNav: boolean; parentId: string | null };

function CategoryFields({
  f,
  setF,
  parents,
  slugPlaceholder,
}: {
  f: FormState;
  setF: (f: FormState) => void;
  parents: CategoryNode[];
  slugPlaceholder: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">
        Name
        <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${inputCls} mt-1`} />
      </label>
      <label className="text-sm">
        Slug (URL)
        <input value={f.slug} placeholder={slugPlaceholder} onChange={(e) => setF({ ...f, slug: e.target.value })} className={`${inputCls} mt-1`} />
      </label>
      <label className="text-sm sm:col-span-2">
        Description
        <textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${inputCls} mt-1`} />
      </label>
      <label className="text-sm">
        Type
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as FormState["type"] })} className={`${inputCls} mt-1`}>
          <option value="STANDARD">Standard</option>
          <option value="GAMES">Games (articles can embed a game)</option>
        </select>
      </label>
      <label className="text-sm">
        Parent
        <select
          value={f.parentId ?? ""}
          onChange={(e) => setF({ ...f, parentId: e.target.value || null })}
          className={`${inputCls} mt-1`}
          disabled={!parents.length && !f.parentId}
        >
          <option value="">(Top level)</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.showInNav} onChange={(e) => setF({ ...f, showInNav: e.target.checked })} />
        Show in site menu
      </label>
    </div>
  );
}

function CategoryForm({ node, parents, onDone }: { node: CategoryNode; parents: CategoryNode[]; onDone: (r: { ok: boolean; message?: string }) => void }) {
  const [f, setF] = useState<FormState>({
    name: node.name,
    slug: node.slug,
    description: node.description,
    type: node.type,
    showInNav: node.showInNav,
    parentId: node.parentId,
  });
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-3 space-y-3 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => onDone(await updateCategoryAction(node.id, f)));
      }}
    >
      <CategoryFields f={f} setF={setF} parents={parents} slugPlaceholder={slugify(f.name)} />
      <button disabled={pending} className={btnPrimary}>
        {pending ? "Saving…" : "Save category"}
      </button>
    </form>
  );
}

function NewCategory({ parents, onDone }: { parents: CategoryNode[]; onDone: (r: { ok: boolean; message?: string }) => void }) {
  const blank: FormState = { name: "", slug: "", description: "", type: "STANDARD", showInNav: true, parentId: null };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<FormState>(blank);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnPrimary}>
        New category
      </button>
    );
  }
  return (
    <form
      className={`${card} space-y-3 p-4`}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createCategoryAction(f);
          onDone(r);
          if (r.ok) {
            setF(blank);
            setOpen(false);
          }
        });
      }}
    >
      <h2 className="font-medium">New category</h2>
      <CategoryFields f={f} setF={setF} parents={parents} slugPlaceholder={f.name ? slugify(f.name) : "auto from name"} />
      <div className="flex gap-2">
        <button disabled={pending || !f.name.trim()} className={btnPrimary}>
          {pending ? "Creating…" : "Create"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}
