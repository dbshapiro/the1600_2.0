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
