"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { deleteToolUploadAction } from "@/lib/pdf-images/actions";

export type ToolUploadRow = { jobId: string; filename: string; images: number; createdAt: string };

/** Past standalone uploads, with an inline-confirmed delete. */
export function ToolUploadList({ rows }: { rows: ToolUploadRow[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!rows.length) return <p className="text-sm text-neutral-500">No PDFs uploaded here yet.</p>;
  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-red-600">{error}</p>}
      <ul className="divide-y rounded-lg border bg-white">
        {rows.map((r) => (
          <li key={r.jobId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
            <Link href={`/admin/media/pdf-images/${r.jobId}`} className="font-medium hover:underline truncate max-w-md">
              {r.filename}
            </Link>
            <span className="text-sm text-neutral-500">
              {r.images} image{r.images === 1 ? "" : "s"}
            </span>
            <span className="ml-auto text-xs text-neutral-400">{new Date(r.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
            <ConfirmButton
              pending={pending}
              question="Delete this PDF and its extracted images? (Photos already sent to articles stay.)"
              onConfirm={() =>
                startTransition(async () => {
                  const res = await deleteToolUploadAction(r.jobId);
                  if (!res.ok) setError(res.error);
                  router.refresh();
                })
              }
            >
              Delete
            </ConfirmButton>
          </li>
        ))}
      </ul>
    </div>
  );
}
