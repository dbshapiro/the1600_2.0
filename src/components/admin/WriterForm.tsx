"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteWriterAction, updateWriterAction } from "@/app/admin/(panel)/writers/actions";
import { slugify } from "@/lib/slug";
import { ImageUpload, type UploadedMedia } from "./ImageUpload";
import { ConfirmButton } from "./ConfirmButton";
import { Flash, btnPrimary, btnSecondary, card, inputCls } from "./ui";

export type WriterData = { id: string; name: string; slug: string; bio: string; photo: UploadedMedia | null; count: number };

export function WriterForm({ writer }: { writer: WriterData }) {
  const router = useRouter();
  const [w, setW] = useState(writer);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-6">
      <form
        className={`${card} space-y-4 p-4`}
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await updateWriterAction({ id: w.id, name: w.name, slug: w.slug, bio: w.bio, photoId: w.photo?.id ?? null });
            setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Saved") : r.message });
            if (r.ok && r.data) {
              setW((x) => ({ ...x, slug: r.data!.slug }));
              router.refresh();
            }
          });
        }}
      >
        <Flash msg={msg} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Name
            <input required value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-sm">
            Slug (URL: /writer/{w.slug || slugify(w.name)})
            <input value={w.slug} onChange={(e) => setW({ ...w, slug: e.target.value })} className={`${inputCls} mt-1`} />
          </label>
        </div>
        <label className="block text-sm">
          Bio
          <textarea rows={5} value={w.bio} onChange={(e) => setW({ ...w, bio: e.target.value })} className={`${inputCls} mt-1`} />
        </label>
        <div className="text-sm">
          <p className="mb-1">Photo</p>
          <ImageUpload value={w.photo} onChange={(m) => setW({ ...w, photo: m })} label="Upload photo" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={pending} className={btnPrimary}>
            {pending ? "Saving…" : "Save writer"}
          </button>
          <a href={`/writer/${writer.slug}`} target="_blank" className="text-sm text-blue-700 hover:underline">
            View page ↗
          </a>
          <Link href={`/admin/articles?writer=${w.id}`} className="text-sm text-neutral-600 hover:underline">
            {writer.count} article{writer.count === 1 ? "" : "s"}
          </Link>
        </div>
      </form>

      <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-4 text-sm`}>
        <p className="text-neutral-600">Is this person listed more than once? Merge the copies into one writer.</p>
        <Link href={`/admin/writers?tick=${w.id}`} className={btnSecondary}>
          Merge with another writer…
        </Link>
      </div>

      <div className={`${card} p-4`}>
        <ConfirmButton
          pending={pending}
          question={`Delete ${writer.name}? They'll be removed from ${writer.count} byline${writer.count === 1 ? "" : "s"}.`}
          onConfirm={() =>
            start(async () => {
              const r = await deleteWriterAction(w.id);
              if (r.ok) router.push("/admin/writers");
              else setMsg({ ok: false, text: r.message });
            })
          }
        >
          Delete writer
        </ConfirmButton>
      </div>
    </div>
  );
}
