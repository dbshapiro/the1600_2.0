"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { btnPrimary, btnSecondary, card } from "@/components/admin/ui";
import { describeCounts } from "@/lib/export/counts";

const PIECE = 4 * 1024 * 1024;

type Report = {
  label: string;
  exportedAt: string;
  damaged: number;
  fresh: boolean;
  added: Record<string, number>;
  alreadyThere: Record<string, number>;
  notes: string[];
};
type Step =
  | { at: "choose" }
  | { at: "busy"; text: string; percent?: number }
  | { at: "confirm"; id: string; report: Report }
  | { at: "done"; report: Report };

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, init).catch(() => {
    throw new Error("Lost contact with the server. Check your connection and try again.");
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Something went wrong (${res.status}). Please try again.`);
  return json;
}
const run = (id: string, action: "check" | "restore"): Promise<Report> =>
  call(`/api/admin/restore/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });

/** Load a backup made on the Export page: upload, look at what's inside, then confirm. */
export function BackupImport() {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ at: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const discard = (id: string) => void fetch(`/api/admin/restore/${id}`, { method: "DELETE" }).catch(() => {});

  async function open(file: File) {
    setError(null);
    if (!/\.(zip|json)$/i.test(file.name)) {
      return setError("Choose a .zip or .json file that came from the Export & backup page.");
    }
    let id = "";
    try {
      setStep({ at: "busy", text: "Uploading…", percent: 0 });
      id = (await call(`/api/admin/restore?name=${encodeURIComponent(file.name)}`, { method: "POST" })).id;
      for (let at = 0; at < file.size; at += PIECE) {
        await call(`/api/admin/restore?id=${id}&offset=${at}`, { method: "POST", body: file.slice(at, at + PIECE) });
        setStep({ at: "busy", text: "Uploading…", percent: Math.round((Math.min(at + PIECE, file.size) / file.size) * 100) });
      }
      setStep({ at: "busy", text: "Looking inside…" });
      setStep({ at: "confirm", id, report: await run(id, "check") });
    } catch (e) {
      if (id) discard(id);
      setError((e as Error).message);
      setStep({ at: "choose" });
    }
  }

  async function restore(id: string) {
    setError(null);
    const before = step;
    setStep({ at: "busy", text: "Adding everything to the site…" });
    try {
      setStep({ at: "done", report: await run(id, "restore") });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setStep(before);
    }
  }

  return (
    <section className={`${card} space-y-4 p-5 text-sm`}>
      <div>
        <h2 className="text-base font-semibold">Backup</h2>
        <p className="text-neutral-600">
          Put back a file saved from{" "}
          <Link href="/admin/export" className="underline">
            Export &amp; backup
          </Link>
          . It only adds what&apos;s missing. Nothing on the site is deleted or replaced.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">
          {error}
        </p>
      )}

      {step.at === "choose" && (
        <>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]);
            }}
            className={`block cursor-pointer rounded border-2 border-dashed p-6 text-center focus-within:ring-2 focus-within:ring-neutral-400 ${dragging ? "border-neutral-900 bg-neutral-50" : "border-neutral-300"}`}
          >
            Drag a backup here, or <span className="underline">browse</span>
            <span className="mt-1 block text-xs text-neutral-500">.zip, or .json for a single article. You&apos;ll see what&apos;s inside before anything is added.</span>
            <input
              type="file"
              accept=".zip,.json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ""; // so choosing the same file again works
                if (f) open(f);
              }}
            />
          </label>
          <p className="text-xs text-neutral-500">
            Did your Mac turn the zip into a folder? Right-click the folder, choose Compress, and use the zip that makes.
          </p>
        </>
      )}

      {step.at === "busy" && (
        <div role="status" className="space-y-2">
          <p>
            {step.text} {step.percent !== undefined && `${step.percent}%`}
          </p>
          {step.percent !== undefined && <progress value={step.percent} max={100} aria-label="Upload progress" className="w-full" />}
          <p className="text-xs text-neutral-500">Keep this page open.</p>
        </div>
      )}

      {step.at === "confirm" && (
        <Confirm
          report={step.report}
          onRestore={() => restore(step.id)}
          onCancel={() => {
            discard(step.id);
            setError(null);
            setStep({ at: "choose" });
          }}
        />
      )}

      {step.at === "done" && (
        <div role="status" className="space-y-3">
          <p className="rounded bg-green-50 px-3 py-2 text-green-800">Done. Added {describeCounts(step.report.added)}.</p>
          <Notes notes={step.report.notes} />
          <div className="flex gap-2">
            <Link href="/admin/articles" className={btnPrimary}>
              See articles
            </Link>
            <button type="button" onClick={() => setStep({ at: "choose" })} className={btnSecondary}>
              Add another backup
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Confirm({ report: r, onRestore, onCancel }: { report: Report; onRestore: () => void; onCancel: () => void }) {
  const something = Object.keys(r.added).length > 0;
  const date = new Date(r.exportedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  return (
    <div className="space-y-3">
      <p>
        <b>{r.label}</b>, saved {date}
      </p>
      {r.damaged > 0 && (
        <p role="alert" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
          {r.damaged} file{r.damaged === 1 ? " in this backup is" : "s in this backup are"} damaged or {r.damaged === 1 ? "was" : "were"} changed after it was made. If you have another copy, use that one.
        </p>
      )}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[9rem_1fr]">
        <dt className="font-medium">Will be added</dt>
        <dd>{describeCounts(r.added)}</dd>
        <dt className="font-medium">Already here</dt>
        <dd>
          {describeCounts(r.alreadyThere)}
          {Object.keys(r.alreadyThere).length > 0 && (
            <span className="text-neutral-500">{r.fresh ? " (this site is new, so they'll be updated to match the backup)" : " (won't change)"}</span>
          )}
        </dd>
      </dl>
      <Notes notes={r.notes} />
      {!something && <p>Everything in this backup is already on the site, so there&apos;s nothing to add.</p>}
      {!r.fresh && (r.alreadyThere.article ?? 0) > 0 && (
        <p className="text-neutral-600">Want the backup&apos;s version of an article instead? Delete that article from the site, then add this backup again.</p>
      )}
      <div className="flex gap-2">
        {something && (
          <button type="button" onClick={onRestore} className={btnPrimary}>
            Add to site
          </button>
        )}
        <button type="button" onClick={onCancel} className={btnSecondary}>
          {something ? "Cancel" : "Close"}
        </button>
      </div>
    </div>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-neutral-700">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}
