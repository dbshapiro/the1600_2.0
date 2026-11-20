"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { Flash } from "@/components/admin/ui";
import { deleteRegionAction, removeSendAction, sendImagesAction } from "@/lib/pdf-images/actions";
import { DEFAULT_DPI, type PdfImageEntry, type SentRecord } from "@/lib/pdf-images/types";
import { RegionCapture } from "./RegionCapture";
import { SendMenu, type ItemTarget, type SendChoice } from "./SendMenu";

export type ToolFile = {
  id: string;
  filename: string;
  entries: PdfImageEntry[];
  /** `${imageId}|${recordIndex}` → is that "sent to" record still in effect? */
  sentActive: Record<string, boolean>;
};

type Msg = { ok: boolean; text: string } | null;

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/**
 * The PDF image tool: extract → grid → select → send. Used by
 * /admin/import/[jobId]/images (with the job's items as targets) and
 * /admin/media/pdf-images/[jobId] (articles only).
 *
 * Server data arrives as props; after every change we call router.refresh(),
 * which re-runs the server page and streams fresh props in without losing
 * this component's local state (selection, open panels).
 */
export function PdfImageTool({ files, items }: { files: ToolFile[]; items: ItemTarget[] }) {
  const router = useRouter();
  const [fileId, setFileId] = useState(files[0]?.id ?? "");
  const file = files.find((f) => f.id === fileId) ?? files[0];
  const [selected, setSelected] = useState<string[]>([]);
  const [showSmall, setShowSmall] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pendingInline, setPendingInline] = useState<{ choice: SendChoice; ids: string[] } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const entries = useMemo(
    () =>
      [...(file?.entries ?? [])].sort(
        (a, b) => a.page - b.page || (a.kind === b.kind ? 0 : a.kind === "embedded" ? -1 : 1) || (a.bbox?.y ?? 0) - (b.bbox?.y ?? 0) || a.createdAt.localeCompare(b.createdAt),
      ),
    [file],
  );
  const smallCount = entries.filter((e) => e.small).length;
  const visible = entries.filter((e) => showSmall || !e.small);
  const hasEmbedded = entries.some((e) => e.kind === "embedded");
  const sel = selected.filter((id) => entries.some((e) => e.id === id));

  if (!file) return <p className="text-sm text-neutral-500">This import has no PDF files.</p>;

  async function extract() {
    setMsg(null);
    setProgress("Reading the PDF…");
    const errors: string[] = [];
    try {
      const infoRes = await fetch(`/api/admin/pdf-images/files/${file.id}/info`);
      const info = await infoRes.json();
      if (!infoRes.ok) throw new Error(info.error ?? "Couldn't read the PDF");
      let found = 0;
      // One request per page: each stays short, and we can show progress.
      for (let p = 1; p <= info.pageCount; p++) {
        setProgress(`Extracting page ${p} of ${info.pageCount}…`);
        const res = await fetch(`/api/admin/pdf-images/files/${file.id}/extract`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ page: p }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) errors.push(`Page ${p}: ${j.error ?? res.status}`);
        else found += j.found;
      }
      setMsg(errors.length ? { ok: false, text: errors.join(" · ") } : { ok: true, text: `Found ${found} image placement${found === 1 ? "" : "s"} on ${info.pageCount} pages.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setProgress(null);
      router.refresh();
    }
  }

  function toggle(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function send(choice: SendChoice, ids = sel) {
    setPendingInline(null);
    setMsg(null);
    startTransition(async () => {
      const res = await sendImagesAction({ fileId: file.id, imageIds: ids, target: choice.target, mode: choice.mode });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      if (choice.mode === "inline") {
        setMsg({ ok: true, text: `Inserted ${ids.length} image${ids.length === 1 ? "" : "s"} at the end of “${res.title}”.` });
      } else {
        let text = `Main photo of “${res.title}” set.`;
        if (res.rest.length && choice.hasArticle) setPendingInline({ choice: { ...choice, mode: "inline" }, ids: res.rest });
        else if (res.rest.length)
          text += ` An article has one main photo, so the other ${res.rest.length} weren't sent (they can go into the body once drafts are created).`;
        setMsg({ ok: true, text });
      }
      setSelected([]);
      router.refresh();
    });
  }

  async function cropToPlaced(e: PdfImageEntry) {
    const p = e.placements?.find((pl) => pl.visibleBbox.w * pl.visibleBbox.h < pl.bbox.w * pl.bbox.h * 0.97) ?? e.placements?.[0];
    if (!p) return;
    setBusyId(e.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/pdf-images/files/${file.id}/region`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ page: p.page, bbox: p.visibleBbox, dpi: DEFAULT_DPI, sourceImageId: e.id }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Capture failed");
      setMsg({ ok: true, text: `Added the placed area as a ${j.width} × ${j.height} px image (${DEFAULT_DPI} DPI).` });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  function removeRecord(e: PdfImageEntry, r: SentRecord) {
    setMsg(null);
    startTransition(async () => {
      const res = await removeSendAction({
        fileId: file.id,
        imageId: e.id,
        rec: { mode: r.mode, target: r.target, ...(r.itemId ? { itemId: r.itemId } : {}), ...(r.articleId ? { articleId: r.articleId } : {}) },
      });
      setMsg(res.ok ? { ok: true, text: `Removed from “${r.title}”.` } : { ok: false, text: res.error });
      router.refresh();
    });
  }

  function deleteRegion(e: PdfImageEntry) {
    startTransition(async () => {
      const res = await deleteRegionAction({ fileId: file.id, imageId: e.id });
      if (!res.ok) setMsg({ ok: false, text: res.error });
      setSelected((cur) => cur.filter((x) => x !== e.id));
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {files.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFileId(f.id);
                setSelected([]);
              }}
              className={`rounded border px-3 py-1.5 text-sm ${f.id === file.id ? "bg-neutral-900 text-white" : "bg-white hover:bg-neutral-50"}`}
            >
              {f.filename}
            </button>
          ))}
        </div>
      )}

      {/* ---- toolbar ---- */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border bg-white p-3">
        <button
          type="button"
          onClick={extract}
          disabled={!!progress}
          className={hasEmbedded ? "rounded border bg-white px-4 py-2 text-sm hover:bg-neutral-50 disabled:opacity-50" : "rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-700 disabled:opacity-50"}
        >
          {progress ?? (hasEmbedded ? "Re-extract" : "Extract images")}
        </button>
        {progress && <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-900" />}
        {smallCount > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showSmall} onChange={(e) => setShowSmall(e.target.checked)} />
            Show small images ({smallCount})
          </label>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span className="text-sm text-neutral-600">{sel.length ? `${sel.length} selected` : "Select images to send them"}</span>
          {sel.length > 0 && (
            <button type="button" className="text-sm text-neutral-600 hover:underline" onClick={() => setSelected([])}>
              Clear
            </button>
          )}
          <SendMenu items={items} count={sel.length} disabled={!sel.length || isPending} onPick={(c) => send(c)} />
        </div>
      </div>

      <Flash msg={msg} />
      {pendingInline && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          <span>
            Insert the other {pendingInline.ids.length} selected image{pendingInline.ids.length === 1 ? "" : "s"} into the body of “{pendingInline.choice.title}”?
          </span>
          <button type="button" className="rounded bg-blue-700 px-2 py-0.5 text-white hover:bg-blue-800" onClick={() => send(pendingInline.choice, pendingInline.ids)}>
            Insert
          </button>
          <button type="button" className="hover:underline" onClick={() => setPendingInline(null)}>
            No thanks
          </button>
        </div>
      )}

      {/* ---- grid ---- */}
      {!entries.length ? (
        <div className="rounded-lg border bg-white p-8 text-center text-sm text-neutral-600">
          {progress ? "Extracting…" : "No images yet. Press “Extract images” to pull every photo out of the PDF at full resolution."}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {visible.map((e) => {
            const order = sel.indexOf(e.id);
            const placed = e.placements?.[0];
            const effDpi = e.kind === "embedded" && e.bbox ? Math.round(e.width / (e.bbox.w / 72)) : null;
            return (
              <li key={e.id} className={`overflow-hidden rounded-lg border bg-white ${order >= 0 ? "ring-2 ring-neutral-900" : ""}`}>
                <label className="relative block cursor-pointer bg-neutral-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={e.url} alt="" loading="lazy" className="h-48 w-full object-contain" />
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded bg-white/90 px-1.5 py-1">
                    <input type="checkbox" checked={order >= 0} onChange={() => toggle(e.id)} aria-label={`Select image from page ${e.page}`} />
                    {order >= 0 && sel.length > 1 && <span className="text-xs font-medium">{order === 0 ? "1 · main" : order + 1}</span>}
                  </span>
                  <span
                    className={`absolute right-2 top-2 rounded px-1.5 py-0.5 text-xs font-medium ${e.kind === "embedded" ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800"}`}
                  >
                    {e.kind === "embedded" ? "Embedded" : `Region · ${e.dpi} DPI`}
                  </span>
                </label>
                <div className="space-y-2 p-3 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">Page {e.page}</span>
                    <span className="text-neutral-600">
                      {e.width} × {e.height} px
                    </span>
                    <span className="text-xs text-neutral-400">{kb(e.bytes)}</span>
                  </div>
                  {e.kind === "embedded" && e.bbox && (
                    <p className="text-xs text-neutral-500">
                      Placed at {e.bbox.w.toFixed(0)} × {e.bbox.h.toFixed(0)} pt{effDpi ? ` (≈${effDpi} DPI)` : ""}
                      {(e.placements?.length ?? 0) > 1 ? ` · used ${e.placements!.length}× (pages ${[...new Set(e.placements!.map((p) => p.page))].join(", ")})` : ""}
                      {e.cropped && placed ? " · cropped in the layout" : ""}
                      {e.small ? " · small" : ""}
                    </p>
                  )}
                  {e.kind === "region" && e.sourceImageId && <p className="text-xs text-neutral-500">Placed area of an embedded image</p>}

                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    <a href={e.url} download className="text-neutral-700 underline-offset-2 hover:underline">
                      Download original
                    </a>
                    {e.kind === "embedded" && (
                      <button type="button" className="text-neutral-700 hover:underline disabled:opacity-50" disabled={busyId === e.id} onClick={() => cropToPlaced(e)}>
                        {busyId === e.id ? "Rendering…" : e.cropped ? "Crop to placed area" : "Render placed area"}
                      </button>
                    )}
                    {e.kind === "region" && (
                      <ConfirmButton onConfirm={() => deleteRegion(e)} question="Delete this capture?" pending={isPending} className="text-red-600 hover:underline">
                        Delete
                      </ConfirmButton>
                    )}
                  </div>

                  {(e.sentTo?.length ?? 0) > 0 && (
                    <ul className="space-y-1 border-t pt-2">
                      {e.sentTo!.map((r, i) => {
                        const active = file.sentActive[`${e.id}|${i}`] ?? true;
                        return (
                          <li key={`${r.at}-${i}`} className="flex flex-wrap items-center gap-x-2 text-xs">
                            <span className={active ? "text-neutral-800" : "text-neutral-400 line-through"}>
                              {r.mode === "main" ? "Main photo of" : "In body of"}: {r.title}
                            </span>
                            {!active && <span className="text-neutral-400">(replaced since)</span>}
                            <ConfirmButton
                              onConfirm={() => removeRecord(e, r)}
                              question={active ? "Remove from the article?" : "Forget this?"}
                              confirmLabel="Remove"
                              pending={isPending}
                              className="text-red-600 hover:underline"
                            >
                              {active ? "Remove from article" : "Dismiss"}
                            </ConfirmButton>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!showSmall && smallCount > 0 && visible.length === 0 && (
        <p className="text-sm text-neutral-500">Only small images (icons, logos) were found — tick “Show small images” to see them.</p>
      )}

      <RegionCapture
        key={file.id}
        fileId={file.id}
        entries={entries}
        onCaptured={(text) => {
          setMsg({ ok: true, text });
          router.refresh();
        }}
      />
    </div>
  );
}
