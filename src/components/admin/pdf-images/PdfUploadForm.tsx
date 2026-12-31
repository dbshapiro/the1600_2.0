"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Upload a PDF for the standalone image tool. Mirrors the import screen:
 * with Vercel Blob configured the browser uploads straight to Blob (Vercel
 * rejects request bodies over 4.5 MB) through the shared /api/blob-upload
 * token route, then sends only the URL; locally the file is POSTed directly.
 */
export function PdfUploadForm({ blobUpload }: { blobUpload: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (!file) return;
    setError(null);
    setBusy("Uploading…");
    try {
      let res: Response;
      if (blobUpload) {
        // /api/blob-upload only issues tokens for paths under imports/
        const { upload } = await import("@vercel/blob/client"); // only needed on Vercel
        const blob = await upload(`imports/${file.name}`, file, {
          access: "public",
          handleUploadUrl: "/api/blob-upload",
          multipart: file.size > 8 * 1024 * 1024,
          onUploadProgress: (p) => setBusy(`Uploading — ${Math.round(p.percentage)}%`),
        });
        res = await fetch("/api/admin/pdf-images/upload", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: blob.url, filename: file.name }),
        });
      } else {
        const fd = new FormData();
        fd.append("file", file);
        res = await fetch("/api/admin/pdf-images/upload", { method: "POST", body: fd });
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Upload failed (${res.status})`);
      router.push(`/admin/media/pdf-images/${json.jobId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <section className="rounded-lg border bg-white p-5 space-y-4 max-w-xl">
      <div>
        <h2 className="font-semibold">Upload a PDF</h2>
        <p className="text-sm text-neutral-600">Any PDF — a whole edition or a single article. Nothing is parsed; you just get its images.</p>
      </div>
      <input
        type="file"
        accept="application/pdf,.pdf"
        className="block w-full text-sm file:mr-3 file:rounded file:border file:bg-white file:px-3 file:py-1.5"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      <button type="button" disabled={!file || !!busy} onClick={start} className="rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-700 disabled:opacity-40">
        {busy ?? "Upload"}
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
