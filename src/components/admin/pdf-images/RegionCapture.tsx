"use client";
import { useEffect, useRef, useState } from "react";
import type { BBox, PdfImageEntry } from "@/lib/pdf-images/types";

type PageInfo = { page: number; x: number; y: number; width: number; height: number };
/** Selection as fractions (0–1) of the preview's width/height, so it survives resizing. */
type Sel = { x0: number; y0: number; x1: number; y1: number };

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Page preview with a drag-to-select rectangle. Uses Pointer Events, which
 * cover mouse, touch and pen with one set of handlers; `touch-action: none`
 * on the overlay stops the browser from scrolling while a finger drags.
 * setPointerCapture keeps the drag going even if the pointer leaves the image.
 */
export function RegionCapture({
  fileId,
  entries,
  onCaptured,
}: {
  fileId: string;
  entries: PdfImageEntry[];
  onCaptured: (msg: string) => void;
}) {
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [dpi, setDpi] = useState(300);
  const [sel, setSel] = useState<Sel | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/pdf-images/files/${fileId}/info`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Couldn't read the PDF");
        if (alive) setPages(j.pages);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [fileId]);

  const info = pages?.find((p) => p.page === page);

  function frac(e: React.PointerEvent) {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  }

  const bbox: BBox | null =
    sel && info
      ? {
          x: info.x + Math.min(sel.x0, sel.x1) * info.width,
          y: info.y + Math.min(sel.y0, sel.y1) * info.height,
          w: Math.abs(sel.x1 - sel.x0) * info.width,
          h: Math.abs(sel.y1 - sel.y0) * info.height,
        }
      : null;
  const usable = bbox && bbox.w >= 4 && bbox.h >= 4;
  const px = (pt: number) => Math.round((pt * dpi) / 72);

  async function capture() {
    if (!bbox) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/pdf-images/files/${fileId}/region`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ page, bbox, dpi }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Capture failed");
      setSel(null);
      onCaptured(`Captured ${j.width} × ${j.height} px from page ${page}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const placed = entries.flatMap((e) =>
    e.kind === "embedded" ? (e.placements ?? []).filter((p) => p.page === page).map((p) => ({ id: e.id, b: p.visibleBbox })) : [],
  );

  return (
    <section className="rounded-lg border bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">Capture a page region</h2>
        <p className="text-sm text-neutral-600">
          Drag a rectangle over anything the list above missed (flattened or vector artwork, a photo with its caption…).
        </p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!pages ? (
        !error && <p className="text-sm text-neutral-500">Loading pages…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-neutral-600">Page</span>
            {pages.map((p) => (
              <button
                key={p.page}
                type="button"
                onClick={() => {
                  setPage(p.page);
                  setSel(null);
                  setLoaded(false);
                }}
                className={`h-8 min-w-8 rounded border px-2 text-sm ${p.page === page ? "bg-neutral-900 text-white" : "bg-white hover:bg-neutral-50"}`}
              >
                {p.page}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-2 text-sm">
              DPI
              <select className="rounded border bg-white px-2 py-1 text-sm" value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
                <option value={150}>150</option>
                <option value={300}>300 (print)</option>
                <option value={600}>600</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
            <div className="relative w-full max-w-2xl select-none overflow-hidden rounded border bg-neutral-100" ref={box}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={page}
                src={`/api/admin/pdf-images/files/${fileId}/page/${page}`}
                alt={`Page ${page}`}
                draggable={false}
                onLoad={() => setLoaded(true)}
                className="block w-full"
                style={info ? { aspectRatio: `${info.width} / ${info.height}` } : undefined}
              />
              {!loaded && <p className="absolute inset-0 grid place-items-center text-sm text-neutral-500">Rendering page {page}…</p>}
              <div
                className="absolute inset-0 cursor-crosshair"
                style={{ touchAction: "none" }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const p = frac(e);
                  drag.current = { id: e.pointerId, ...p };
                  setSel({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
                }}
                onPointerMove={(e) => {
                  if (drag.current?.id !== e.pointerId) return;
                  const p = frac(e);
                  setSel({ x0: drag.current.x, y0: drag.current.y, x1: p.x, y1: p.y });
                }}
                onPointerUp={(e) => {
                  if (drag.current?.id === e.pointerId) drag.current = null;
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
              >
                {info &&
                  placed.map((p, i) => (
                    <div
                      key={`${p.id}-${i}`}
                      title="Embedded image (visible area)"
                      className="pointer-events-none absolute border border-dashed border-amber-500"
                      style={{
                        left: `${((p.b.x - info.x) / info.width) * 100}%`,
                        top: `${((p.b.y - info.y) / info.height) * 100}%`,
                        width: `${(p.b.w / info.width) * 100}%`,
                        height: `${(p.b.h / info.height) * 100}%`,
                      }}
                    />
                  ))}
                {sel && (
                  <div
                    className="pointer-events-none absolute border-2 border-blue-600 bg-blue-500/15"
                    style={{
                      left: `${Math.min(sel.x0, sel.x1) * 100}%`,
                      top: `${Math.min(sel.y0, sel.y1) * 100}%`,
                      width: `${Math.abs(sel.x1 - sel.x0) * 100}%`,
                      height: `${Math.abs(sel.y1 - sel.y0) * 100}%`,
                    }}
                  />
                )}
              </div>
            </div>

            <div className="space-y-2 text-sm lg:w-64">
              {usable && bbox ? (
                <>
                  <p>
                    Selection: {bbox.w.toFixed(0)} × {bbox.h.toFixed(0)} pt
                  </p>
                  <p className="text-neutral-600">
                    → {px(bbox.w)} × {px(bbox.h)} px at {dpi} DPI
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={capture} disabled={busy} className="rounded bg-neutral-900 px-3 py-1.5 text-white hover:bg-neutral-700 disabled:opacity-50">
                      {busy ? "Capturing…" : `Capture at ${dpi} DPI`}
                    </button>
                    <button type="button" onClick={() => setSel(null)} className="text-neutral-600 hover:underline">
                      Clear
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-neutral-500">Drag on the page to select an area. Dashed boxes show embedded images already in the list.</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
