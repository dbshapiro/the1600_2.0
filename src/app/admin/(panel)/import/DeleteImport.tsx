"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import type { ImportContents } from "@/lib/import/jobs";
import { btnSecondary } from "@/components/admin/ui";
import { deleteJob, getImportContents } from "./[jobId]/actions";

const count = (n: number, word = "article") => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * A delete button plus the dialog it opens. Used in the import list (trash
 * can) and on an import's review page. <dialog> is the browser's own modal:
 * it traps focus, closes on Escape and gives focus back to the button.
 */
export function DeleteImport(props: { jobId: string; label?: string; leavePage?: boolean; className: string; children: ReactNode }) {
  const { jobId, label, leavePage = false } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  // null = still counting
  const [contents, setContents] = useState<ImportContents | null>(null);
  const [withArticles, setWithArticles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const made = contents ? contents.drafts + contents.published : 0;
  const deleting = pending && !!contents;

  // The counts are fetched on opening, so they're right even if drafts were just created.
  function open() {
    setContents(null);
    setWithArticles(false);
    setError(null);
    dialog.current?.showModal();
    start(async () => {
      try {
        const c = await getImportContents(jobId);
        if (c) setContents(c);
        else setError("This import was already deleted. Reload the page to update the list.");
      } catch (e) {
        unstable_rethrow(e);
        setError("Couldn't check what's in this import. Close this and try again.");
      }
    });
  }

  function remove() {
    setError(null);
    start(async () => {
      try {
        const r = await deleteJob({ jobId, leavePage, ...(withArticles ? { articles: made } : {}) });
        if (r.ok) dialog.current?.close();
        else setError(`Nothing was deleted. ${r.message}`);
      } catch (e) {
        unstable_rethrow(e); // redirect() travels as an error; let Next.js handle it
        setError("Something went wrong, so the import may not have been deleted. Reload the page to check.");
      }
    });
  }

  return (
    <>
      <button type="button" aria-label={label} title={label && "Delete import"} className={props.className} onClick={open}>
        {props.children}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`delete-${jobId}`}
        onCancel={(e) => deleting && e.preventDefault()}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border bg-white p-5 text-left text-sm text-neutral-800 shadow-lg backdrop:bg-black/40"
      >
        <div className="space-y-3">
          <h2 id={`delete-${jobId}`} className="text-lg font-semibold">
            Delete this import?
          </h2>
          {contents ? (
            <>
              <p className="font-medium break-words">{contents.filename}</p>
              <p>
                This deletes the uploaded {contents.fileCount === 1 ? "file" : "files"}
                {contents.notMade > 0 && ` and ${count(contents.notMade)} not yet made into ${contents.notMade === 1 ? "a draft" : "drafts"}`}. It can&apos;t be undone.
              </p>
              {made > 0 && (
                <>
                  <label className="flex items-start gap-2 rounded border p-3">
                    <input type="checkbox" className="mt-0.5" checked={withArticles} disabled={deleting} onChange={(e) => setWithArticles(e.target.checked)} />
                    <span>
                      Also delete the {count(made)} made from this import (
                      {[contents.drafts && count(contents.drafts, "draft"), contents.published && `${contents.published} published`].filter(Boolean).join(", ")})
                    </span>
                  </label>
                  <p className={withArticles ? "text-red-700" : "text-neutral-600"}>
                    {!withArticles
                      ? `Leave this unticked to keep ${made === 1 ? "that article" : "those articles"}.`
                      : contents.published > 0
                        ? `${count(contents.published, "published article")} will disappear from the public website.`
                        : `${made === 1 ? "That draft" : "Those drafts"} will be deleted for good.`}
                  </p>
                </>
              )}
            </>
          ) : (
            !error && <p className="text-neutral-500">Checking what&apos;s in it…</p>
          )}
          {error && (
            <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" autoFocus className={btnSecondary} disabled={deleting} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="button" className="rounded bg-red-700 px-3 py-1.5 text-sm text-white hover:bg-red-800 disabled:opacity-40" disabled={pending || !contents} onClick={remove}>
              {deleting ? "Deleting…" : withArticles ? `Delete import and ${count(made)}` : "Delete import"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
