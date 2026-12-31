"use client";
import { useEffect, useRef, useState } from "react";
import type { UploadedMedia } from "@/components/admin/ImageUpload";
import { PREVIEW_READY, PREVIEW_URL, previewLook } from "./preview-message";
import type { AppearanceValues } from "./theme";

/** The page is laid out this wide, so it uses its desktop layout, then shrunk to fit the panel. */
const PAGE_WIDTH = 1200;

/**
 * The real homepage with the settings chosen in the editor, saved or not. It's
 * an <iframe> because the page's styles depend on the width of its window; in
 * a plain <div> in this narrow panel they would give the phone layout.
 */
export function LivePreview({ values, logo }: { values: AppearanceValues; logo: UploadedMedia | null }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  // Counts the frame's "ready" messages, so a reloaded frame is sent the current values again.
  const [ready, setReady] = useState(0);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || !frame.current || e.source !== frame.current.contentWindow) return;
      if (e.data === PREVIEW_READY) setReady((n) => n + 1);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(previewLook(values, logo), location.origin);
  }, [ready, values, logo]);

  useEffect(() => {
    const el = box.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = size ? size.width / PAGE_WIDTH : 1;
  return (
    <div
      ref={box}
      className="relative h-[70vh] overflow-hidden rounded-lg border border-neutral-300 bg-white shadow-sm xl:h-[calc(100vh-4rem)]"
    >
      {!ready && <p className="p-6 text-center text-sm text-neutral-500">Loading preview…</p>}
      {/* Added only once measured, by which time the listener above is there to hear "ready". */}
      {size && (
        <iframe
          ref={frame}
          title="Live preview of the homepage"
          src={PREVIEW_URL}
          className={`absolute left-0 top-0 origin-top-left ${ready ? "" : "opacity-0"}`}
          style={{ width: PAGE_WIDTH, height: size.height / scale, transform: `scale(${scale})` }}
        />
      )}
    </div>
  );
}
