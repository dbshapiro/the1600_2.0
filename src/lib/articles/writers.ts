import "server-only";
import { db } from "../db";
import { uniqueSlug } from "../slug";

/** Create a writer with a unique slug. Name is trimmed; throws on blank. */
export async function createWriter(name: string) {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new Error("Writer name is required");
  const slug = await uniqueSlug(clean, async (s) => !!(await db.writer.findUnique({ where: { slug: s } })));
  return db.writer.create({ data: { name: clean, slug } });
}

/**
 * Find a writer by exact (case-insensitive) name, or create one.
 * Intended for imports: pass names as printed, get writer ids back in order.
 */
export async function findOrCreateWriters(names: string[]): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const found = await db.writer.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
    const w = found ?? (await createWriter(name));
    if (!out.some((o) => o.id === w.id)) out.push({ id: w.id, name: w.name });
  }
  return out;
}

/**
 * Move every article link from writer `fromId` to `intoId`, then delete `fromId`.
 * If an article already credits both, the merged writer keeps the earlier byline slot.
 */
export async function mergeWriters(fromId: string, intoId: string) {
  if (fromId === intoId) throw new Error("Pick two different writers");
  return db.$transaction(async (tx) => {
    const [from, into] = await Promise.all([
      tx.writer.findUnique({ where: { id: fromId }, include: { articles: true } }),
      tx.writer.findUnique({ where: { id: intoId } }),
    ]);
    if (!from || !into) throw new Error("Writer not found");
    for (const link of from.articles) {
      const clash = await tx.articleWriter.findUnique({
        where: { articleId_writerId: { articleId: link.articleId, writerId: intoId } },
      });
      if (clash) {
        if (link.position < clash.position) {
          await tx.articleWriter.update({
            where: { articleId_writerId: { articleId: link.articleId, writerId: intoId } },
            data: { position: link.position },
          });
        }
      } else {
        await tx.articleWriter.create({ data: { articleId: link.articleId, writerId: intoId, position: link.position } });
      }
    }
    // Keep useful profile data the target lacks.
    await tx.writer.update({
      where: { id: intoId },
      data: { bio: into.bio || from.bio, photoId: into.photoId ?? from.photoId },
    });
    await tx.writer.delete({ where: { id: fromId } }); // cascades remaining links
    return { moved: from.articles.length };
  });
}
