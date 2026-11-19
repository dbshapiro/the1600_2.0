"use client";
import { useState, useTransition } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { createFieldAction, deleteFieldAction, reorderFieldsAction, updateFieldAction } from "@/app/admin/(panel)/fields/actions";
import { CUSTOM_FIELD_TYPES } from "@/lib/fields";
import type { FieldType } from "@/generated/prisma/enums";
import { SortableRow, useDragSensors } from "./SortableRow";
import { ConfirmButton } from "./ConfirmButton";
import { Flash, btnPrimary, card, inputCls } from "./ui";

export type FieldRow = {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  builtIn: boolean;
  required: boolean;
  showOnArticlePage: boolean;
  helpText: string;
};

const TYPE_LABEL: Record<string, string> = {
  ...Object.fromEntries(CUSTOM_FIELD_TYPES.map((t) => [t.type, t.label])),
  WRITERS: "Writers",
  EDITION: "Edition",
  CATEGORIES: "Categories",
  EMBED: "Embed code",
};

export function FieldsEditor({ initial }: { initial: FieldRow[] }) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const sensors = useDragSensors();

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = rows.findIndex((r) => r.id === active.id);
    const to = rows.findIndex((r) => r.id === over.id);
    const next = arrayMove(rows, from, to);
    setRows(next); // update the screen immediately ("optimistic"), then persist
    start(async () => {
      const r = await reorderFieldsAction(next.map((x) => x.id));
      setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Saved") : r.message });
      if (!r.ok) setRows(rows);
    });
  }

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      {/* `id` keeps dnd-kit's generated accessibility ids identical on server and client */}
      <DndContext id="fields-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
          <div className={`${card} divide-y`}>
            {rows.map((f) => (
              <SortableRow key={f.id} id={f.id} className="bg-white">
                {(handle) => (
                  <div className="p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {handle}
                      <span className="font-medium">{f.label}</span>
                      <code className="rounded bg-neutral-100 px-1.5 text-xs text-neutral-600">{f.key}</code>
                      <span className="text-xs text-neutral-500">{TYPE_LABEL[f.type] ?? f.type}</span>
                      {f.builtIn && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-700">Built-in</span>}
                      {f.required && <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Required</span>}
                      {!f.showOnArticlePage && <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">Hidden on site</span>}
                      <button
                        type="button"
                        onClick={() => setEditing(editing === f.id ? null : f.id)}
                        className="ml-auto text-sm text-blue-700 hover:underline"
                      >
                        {editing === f.id ? "Close" : "Edit"}
                      </button>
                    </div>
                    {editing === f.id && (
                      <FieldForm
                        field={f}
                        onSaved={(u) => {
                          setRows((rs) => rs.map((r) => (r.id === u.id ? u : r)));
                          setEditing(null);
                          setMsg({ ok: true, text: `Saved “${u.label}”.` });
                        }}
                        onDeleted={(text) => {
                          setRows((rs) => rs.filter((r) => r.id !== f.id));
                          setMsg({ ok: true, text });
                        }}
                        onError={(text) => setMsg({ ok: false, text })}
                      />
                    )}
                  </div>
                )}
              </SortableRow>
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {pending && <p className="text-sm text-neutral-500">Saving order…</p>}

      <AddField
        onAdded={(row, text) => {
          setRows((rs) => [...rs, row]);
          setMsg({ ok: true, text });
        }}
        onError={(text) => setMsg({ ok: false, text })}
      />
    </div>
  );
}

function FieldForm({
  field,
  onSaved,
  onDeleted,
  onError,
}: {
  field: FieldRow;
  onSaved: (f: FieldRow) => void;
  onDeleted: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [f, setF] = useState(field);
  const [pending, start] = useTransition();
  return (
    <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2">
      <label className="text-sm">
        Label
        <input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} className={`${inputCls} mt-1`} />
      </label>
      <label className="text-sm">
        Help text
        <input value={f.helpText} onChange={(e) => setF({ ...f, helpText: e.target.value })} className={`${inputCls} mt-1`} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} />
        Required to publish
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.showOnArticlePage} onChange={(e) => setF({ ...f, showOnArticlePage: e.target.checked })} />
        Show on article page
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button
          type="button"
          disabled={pending}
          className={btnPrimary}
          onClick={() =>
            start(async () => {
              const r = await updateFieldAction({
                id: f.id,
                label: f.label,
                helpText: f.helpText,
                required: f.required,
                showOnArticlePage: f.showOnArticlePage,
              });
              if (r.ok) onSaved(f);
              else onError(r.message);
            })
          }
        >
          {pending ? "Saving…" : "Save field"}
        </button>
        {field.builtIn ? (
          <span className="text-xs text-neutral-500">Built-in fields can&apos;t be deleted and their key/type are fixed.</span>
        ) : (
          <ConfirmButton
            pending={pending}
            question={`Delete “${field.label}”? Its value will be erased from every article.`}
            onConfirm={() =>
              start(async () => {
                const r = await deleteFieldAction(field.id);
                if (r.ok) onDeleted(r.message ?? "Deleted");
                else onError(r.message);
              })
            }
          >
            Delete field
          </ConfirmButton>
        )}
      </div>
    </div>
  );
}

function AddField({ onAdded, onError }: { onAdded: (row: FieldRow, m: string) => void; onError: (m: string) => void }) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("TEXT");
  const [pending, start] = useTransition();
  return (
    <form
      className={`${card} space-y-3 p-4`}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createFieldAction({ label, type });
          if (r.ok && r.data) {
            setLabel("");
            onAdded(r.data, r.message ?? "Added");
          } else if (!r.ok) onError(r.message);
        });
      }}
    >
      <h2 className="font-medium">Add custom field</h2>
      <div className="flex flex-wrap gap-2">
        <input
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label, e.g. Pull quote"
          className={`${inputCls} min-w-48 flex-1`}
        />
        <select value={type} onChange={(e) => setType(e.target.value as FieldType)} className={`${inputCls} w-auto`}>
          {CUSTOM_FIELD_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </select>
        <button disabled={pending || !label.trim()} className={btnPrimary}>
          {pending ? "Adding…" : "Add field"}
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        New fields are added at the end of the form. Deleting a custom field later also erases its saved values from all articles.
      </p>
    </form>
  );
}
