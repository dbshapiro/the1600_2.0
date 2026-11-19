import Link from "next/link";
import { db } from "@/lib/db";
import { PageHeader, btnSecondary, card, inputCls } from "@/components/admin/ui";
import { findDuplicateGroups } from "@/lib/articles/names";
import { MergeWriterButton } from "@/components/admin/WriterForm";
import { NewWriterForm } from "@/components/admin/NewWriterForm";

export const metadata = { title: "Writers" };

export default async function WritersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const all = await db.writer.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { articles: true } }, photo: true },
  });
  const writers = q ? all.filter((w) => w.name.toLowerCase().includes(q.toLowerCase())) : all;
  // Writers whose names only differ by class year / case / spacing, e.g. "Tillie Solomon ‘27" vs "Tillie Solomon".
  const dupes = findDuplicateGroups(all);

  return (
    <div className="max-w-5xl">
      <PageHeader title="Writers" />
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <form className="flex flex-1 gap-2">
          <input name="q" defaultValue={q} placeholder="Search writers…" className={`${inputCls} max-w-sm`} />
          <button className={btnSecondary}>Search</button>
          {q && (
            <Link href="/admin/writers" className="px-2 py-2 text-sm text-neutral-600 hover:underline">
              Clear
            </Link>
          )}
        </form>
        <NewWriterForm />
      </div>

      {dupes.length > 0 && !q && (
        <div className={`${card} mb-4 border-amber-200 bg-amber-50 p-4 text-sm`}>
          <h2 className="mb-2 font-medium text-amber-900">Possible duplicates</h2>
          <ul className="space-y-2">
            {dupes.map((g) => {
              // suggest keeping the one with the most articles
              const sorted = [...g].sort((a, b) => b._count.articles - a._count.articles);
              const keep = sorted[0];
              return (
                <li key={keep.id} className="flex flex-wrap items-center gap-2">
                  {sorted.map((w) => (
                    <span key={w.id}>
                      <Link href={`/admin/writers/${w.id}`} className="underline">
                        {w.name}
                      </Link>{" "}
                      <span className="text-amber-800">({w._count.articles})</span>
                    </span>
                  ))}
                  {sorted.slice(1).map((w) => (
                    <MergeWriterButton key={w.id} fromId={w.id} fromName={w.name} intoId={keep.id} intoName={keep.name} />
                  ))}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[520px] text-sm">
          <thead className="border-b bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Slug</th>
              <th className="px-3 py-2">Articles</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {writers.map((w) => (
              <tr key={w.id} className="border-b last:border-0 hover:bg-neutral-50">
                <td className="px-3 py-2">
                  <Link href={`/admin/writers/${w.id}`} className="flex items-center gap-2 font-medium hover:underline">
                    {w.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={w.photo.url} alt="" className="h-7 w-7 rounded-full object-cover" />
                    ) : (
                      <span className="h-7 w-7 rounded-full bg-neutral-200" />
                    )}
                    {w.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-neutral-500">{w.slug}</td>
                <td className="px-3 py-2">
                  <Link href={`/admin/articles?writer=${w.id}`} className="hover:underline">
                    {w._count.articles}
                  </Link>
                </td>
                <td className="px-3 py-2 text-right">
                  <a href={`/writer/${w.slug}`} target="_blank" className="text-neutral-500 hover:underline">
                    View page ↗
                  </a>
                </td>
              </tr>
            ))}
            {!writers.length && (
              <tr>
                <td colSpan={4} className="px-3 py-10 text-center text-neutral-500">
                  No writers found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-neutral-500">{writers.length} writer{writers.length === 1 ? "" : "s"}</p>
    </div>
  );
}
