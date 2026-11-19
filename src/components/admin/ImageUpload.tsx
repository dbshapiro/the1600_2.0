"use client";
import { useRef, useState } from "react";

export type UploadedMedia = { id: string; url: string; width?: number | null; height?: number | null; alt?: string };

/**
 * Reusable PNG/JPEG picker. Uploads immediately to /api/admin/media and reports
 * the created Media row via onChange. Pass value=null to show the empty state.
 */
export function ImageUpload({
  value,
  onChange,
  label = "Upload image",
}: {
  value: UploadedMedia | null;
  onChange: (m: UploadedMedia | null) => void;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/admin/media", { method: "POST", body: fd });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) return setError(json.error ?? "Upload failed");
    onChange(json);
  }

  return (
    <div className="space-y-2">
      {value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value.url} alt="" className="max-h-48 rounded border object-contain bg-neutral-100" />
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="rounded border bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50"
        >
          {busy ? "Uploading…" : value ? "Replace" : label}
        </button>
        {value && (
          <button type="button" onClick={() => onChange(null)} className="text-sm text-red-600 hover:underline">
            Remove
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
