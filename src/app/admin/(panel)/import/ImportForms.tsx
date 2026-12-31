"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Option = { id: string; label?: string; name?: string };
const ACCEPT_SINGLE = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Upload cards. When the server has Vercel Blob configured, files go straight
 * from the browser to Blob storage (no 4.5 MB request limit) and only their
 * URLs are sent to our API; locally the files are POSTed directly.
 */
export function ImportForms({ editions, categories, blobUpload }: { editions: Option[]; categories: Option[]; blobUpload: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "full" | "single">(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [fullFile, setFullFile] = useState<File | null>(null);
  const [fullEdition, setFullEdition] = useState("");
  const [singles, setSingles] = useState<File[]>([]);
  const [singleEdition, setSingleEdition] = useState("");
  const [singleCategory, setSingleCategory] = useState("");
  const [dragging, setDragging] = useState(false);
  const singleInput = useRef<HTMLInputElement>(null);

  async function start(kind: "FULL_EDITION" | "SINGLE", files: File[], editionId: string, categoryId: string) {
    setError(null);
    setBusy(kind === "FULL_EDITION" ? "full" : "single");
    try {
      let res: Response;
      if (blobUpload) {
        const uploaded: { url: string; filename: string }[] = [];
        for (const [i, f] of files.entries()) {
          setProgress(`Uploading ${f.name} (${i + 1}/${files.length})…`);
          const { upload } = await import("@vercel/blob/client"); // only needed on Vercel
          const blob = await upload(`imports/${f.name}`, f, {
            access: "public",
            handleUploadUrl: "/api/blob-upload",
            multipart: f.size > 8 * 1024 * 1024,
            onUploadProgress: (p) => setProgress(`Uploading ${f.name} (${i + 1}/${files.length}) — ${Math.round(p.percentage)}%`),
          });
          uploaded.push({ url: blob.url, filename: f.name });
        }
        setProgress("Creating import…");
        res = await fetch("/api/admin/import", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, editionId: editionId || null, categoryId: categoryId || null, files: uploaded }),
        });
      } else {
        setProgress("Uploading…");
        const fd = new FormData();
        fd.append("kind", kind);
        fd.append("editionId", editionId);
        fd.append("categoryId", categoryId);
        for (const f of files) fd.append("files", f);
        res = await fetch("/api/admin/import", { method: "POST", body: fd });
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Upload failed (${res.status})`);
      router.push(`/admin/import/${json.jobId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
      setProgress("");
    }
  }

  function addSingles(list: FileList | File[]) {
    const ok = Array.from(list).filter((f) => /\.(pdf|docx)$/i.test(f.name));
    if (ok.length < Array.from(list).length) setError("Only .pdf and .docx files can be imported (old .doc files: save as .docx first).");
    setSingles((cur) => [...cur, ...ok.filter((f) => !cur.some((c) => c.name === f.name && c.size === f.size))]);
  }

  const select = "w-full rounded border bg-white px-2 py-1.5 text-sm";

  return (
    <div className="space-y-3">
      <div className="grid gap-4 md:grid-cols-2">
        {/* ---- Full edition ---- */}
        <section className="rounded-lg border bg-white p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Full edition (PDF)</h2>
            <p className="text-sm text-neutral-600">The whole printed paper. It&apos;s split into separate articles for you to check.</p>
          </div>
          <label className="block">
            <span className="text-sm font-medium">PDF file</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="mt-1 block w-full text-sm file:mr-3 file:rounded file:border file:bg-white file:px-3 file:py-1.5"
              onChange={(e) => setFullFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Edition</span>
            <select className={select} value={fullEdition} onChange={(e) => setFullEdition(e.target.value)}>
              <option value="">Detect from the cover</option>
              {editions.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!fullFile || !!busy}
            onClick={() => fullFile && start("FULL_EDITION", [fullFile], fullEdition, "")}
            className="rounded bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-40"
          >
            {busy === "full" ? progress || "Working…" : "Upload and parse"}
          </button>
        </section>

        {/* ---- Single articles ---- */}
        <section className="rounded-lg border bg-white p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Single articles (Word / PDF)</h2>
            <p className="text-sm text-neutral-600">One article per file. Drop as many as you like.</p>
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => singleInput.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && singleInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addSingles(e.dataTransfer.files);
            }}
            className={`rounded border-2 border-dashed p-6 text-center text-sm cursor-pointer ${dragging ? "border-neutral-900 bg-neutral-50" : "border-neutral-300"}`}
          >
            Drag .docx or .pdf files here, or <span className="underline">browse</span>
            <input
              ref={singleInput}
              type="file"
              multiple
              accept={ACCEPT_SINGLE}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addSingles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {singles.length > 0 && (
            <ul className="text-sm space-y-1 max-h-40 overflow-auto">
              {singles.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-2">
                  <span className="truncate">{f.name}</span>
                  <span className="text-neutral-400 text-xs">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                  <button type="button" className="ml-auto text-red-600 text-xs hover:underline" onClick={() => setSingles(singles.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-sm font-medium">Default edition</span>
              <select className={select} value={singleEdition} onChange={(e) => setSingleEdition(e.target.value)}>
                <option value="">None</option>
                {editions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">Default category</span>
              <select className={select} value={singleCategory} onChange={(e) => setSingleCategory(e.target.value)}>
                <option value="">None</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={!singles.length || !!busy}
            onClick={() => start("SINGLE", singles, singleEdition, singleCategory)}
            className="rounded bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-40"
          >
            {busy === "single" ? progress || "Working…" : `Upload ${singles.length || ""} file${singles.length === 1 ? "" : "s"}`}
          </button>
        </section>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
