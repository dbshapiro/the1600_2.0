"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PROVIDERS } from "@/lib/ai/providers";

type FileStatus = { id: string; filename: string; status: string; error: string };

/**
 * Shown while a job is parsing. It kicks off processing (POST …/process,
 * repeated while files remain — each call stops early enough to fit in
 * Vercel's time limit) and polls the job's status every few seconds.
 * When parsing finishes, router.refresh() re-renders the server page, which
 * then shows the review screen instead of this panel.
 */
export function ProcessingPanel({ jobId, files: initialFiles, aiName }: { jobId: string; files: FileStatus[]; aiName: string | null }) {
  const router = useRouter();
  const [files, setFiles] = useState(initialFiles);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // React dev mode runs effects twice
    started.current = true;
    // No cleanup/cancel here: in dev, React mounts → unmounts → remounts once,
    // and we still want this single processing loop to finish.
    (async () => {
      for (let round = 0; round < 200; round++) {
        const res = await fetch(`/api/admin/import/${jobId}/process`, { method: "POST" }).catch(() => null);
        const json = res ? await res.json().catch(() => ({})) : {};
        if (!res || !res.ok) {
          setError(json.error ?? "Processing request failed — it may still be running; this page keeps checking.");
          return;
        }
        if (!json.remaining) break;
      }
      router.refresh();
    })();
  }, [jobId, router]);

  useEffect(() => {
    const t = setInterval(async () => {
      setElapsed((e) => e + 3);
      const res = await fetch(`/api/admin/import/${jobId}`).catch(() => null);
      if (res?.status === 404) {
        // Deleted in another tab: refresh to the "not found" page instead of spinning forever.
        clearInterval(t);
        router.refresh();
      }
      if (!res?.ok) return;
      const json = await res.json();
      setFiles(json.files);
      if (json.status !== "PENDING" && json.status !== "PROCESSING") {
        clearInterval(t);
        router.refresh();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [jobId, router]);

  const done = files.filter((f) => f.status === "READY" || f.status === "FAILED").length;

  return (
    <div className="rounded-lg border bg-white p-6 space-y-4 max-w-2xl">
      <div className="flex items-center gap-3">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-900" />
        <p className="font-medium">
          Parsing {files.length > 1 ? `${done} of ${files.length} files` : "the file"}… <span className="text-neutral-500 font-normal">{elapsed}s</span>
        </p>
      </div>
      <p className="text-sm text-neutral-600">
        {aiName
          ? `Rendering page previews, pulling out photos and asking ${aiName} to split the articles. A full edition usually takes one to three minutes${aiName === PROVIDERS.local.label ? " on cloud AI — a local model can take much longer" : "; rate limits can add a minute"}.`
          : "Rendering page previews, pulling out photos and splitting articles by layout. This takes a few seconds."}{" "}
        Keep this tab open.
      </p>
      {files.length > 1 && (
        <ul className="text-sm space-y-1">
          {files.map((f) => (
            <li key={f.id} className="flex gap-2">
              <span className="w-20 text-neutral-500">{{ PENDING: "waiting", PROCESSING: "parsing…", READY: "done", FAILED: "failed" }[f.status] ?? f.status}</span>
              <span className="truncate">{f.filename}</span>
              {f.error && <span className="text-red-600 truncate">{f.error}</span>}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
