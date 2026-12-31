"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createEditionAction, deleteEditionAction, updateEditionAction } from "@/app/admin/(panel)/editions/actions";
import { SEASONS, editionLabel, seasonLabel } from "@/lib/editions";
import type { Season } from "@/generated/prisma/enums";
import { ConfirmButton } from "./ConfirmButton";
import { Flash, btnPrimary, btnSecondary, card, inputCls } from "./ui";

export type EditionRow = { id: string; season: Season; year: number; label: string; slug: string; count: number };
type Done = (r: { ok: boolean; message?: string }) => void;

export function EditionsManager({ initial }: { initial: EditionRow[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const done: Done = (r) => {
    setMsg({ ok: r.ok, text: r.message ?? (r.ok ? "Saved" : "Error") });
    if (r.ok) router.refresh(); // server re-renders the list with fresh rows
  };
  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <EditionForm submitLabel="Create edition" onSubmit={(v) => createEditionAction(v)} onDone={done} resetOnOk />
      <div className={`${card} divide-y`}>
        {initial.map((e) => (
          <EditionItem key={`${e.id}-${e.label}-${e.year}-${e.season}`} e={e} onDone={done} />
        ))}
        {!initial.length && <p className="p-6 text-center text-sm text-neutral-500">No editions yet.</p>}
      </div>
    </div>
  );
}

function EditionItem({ e, onDone }: { e: EditionRow; onDone: Done }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="p-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">{e.label}</span>
        <code className="text-xs text-neutral-500">{e.slug}</code>
        <Link href={`/admin/articles?edition=${e.id}`} className="text-neutral-600 hover:underline">
          View articles ({e.count})
        </Link>
        <span className="ml-auto flex items-center gap-3">
          <Link href={`/admin/export?edition=${e.id}`} className="text-blue-700 hover:underline">
            Export
          </Link>
          <button type="button" onClick={() => setEditing(!editing)} className="text-blue-700 hover:underline">
            {editing ? "Close" : "Edit"}
          </button>
          <ConfirmButton
            pending={pending}
            question={`Delete ${e.label}? ${e.count} article${e.count === 1 ? "" : "s"} will have no edition.`}
            onConfirm={() => start(async () => onDone(await deleteEditionAction(e.id)))}
          >
            Delete
          </ConfirmButton>
        </span>
      </div>
      {editing && (
        <div className="mt-3 border-t pt-3">
          <EditionForm
            initial={e}
            submitLabel="Save"
            onSubmit={(v) => updateEditionAction(e.id, v)}
            onDone={(r) => {
              onDone(r);
              if (r.ok) setEditing(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function EditionForm({
  initial,
  submitLabel,
  onSubmit,
  onDone,
  resetOnOk,
}: {
  initial?: EditionRow;
  submitLabel: string;
  onSubmit: (v: { season: Season; year: number; label?: string }) => Promise<{ ok: boolean; message?: string }>;
  onDone: Done;
  resetOnOk?: boolean;
}) {
  const [season, setSeason] = useState<Season>(initial?.season ?? "FALL");
  const [year, setYear] = useState(initial?.year ?? new Date().getFullYear());
  // Only send a label if the manager typed a custom one; otherwise it follows season + year.
  const custom = initial && initial.label !== editionLabel(initial.season, initial.year) ? initial.label : "";
  const [label, setLabel] = useState(custom);
  const [pending, start] = useTransition();
  return (
    <form
      className={initial ? "flex flex-wrap items-end gap-2" : `${card} flex flex-wrap items-end gap-2 p-4`}
      onSubmit={(ev) => {
        ev.preventDefault();
        start(async () => {
          const r = await onSubmit({ season, year, label: label.trim() || undefined });
          onDone(r);
          if (r.ok && resetOnOk) setLabel("");
        });
      }}
    >
      {!initial && <h2 className="w-full font-medium">New edition</h2>}
      <label className="text-sm">
        Season
        <select value={season} onChange={(e) => setSeason(e.target.value as Season)} className={`${inputCls} mt-1 w-32`}>
          {SEASONS.map((s) => (
            <option key={s} value={s}>
              {seasonLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Year
        <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className={`${inputCls} mt-1 w-24`} />
      </label>
      <label className="min-w-48 flex-1 text-sm">
        Display label
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={editionLabel(season, year)}
          className={`${inputCls} mt-1`}
        />
      </label>
      <button disabled={pending} className={initial ? btnSecondary : btnPrimary}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
