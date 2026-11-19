import "server-only";
import { db } from "../db";

export type CategoryPathOption = {
  id: string;
  name: string;
  path: string; // "Parent › Child"
  parentId: string | null;
  type: "STANDARD" | "GAMES";
};

/** All categories in tree order (parent, then its children), labelled "Parent › Child". */
export async function categoryOptions(): Promise<CategoryPathOption[]> {
  const all = await db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const top = all.filter((c) => !c.parentId || !all.some((p) => p.id === c.parentId));
  const out: CategoryPathOption[] = [];
  for (const p of top) {
    out.push({ id: p.id, name: p.name, path: p.name, parentId: null, type: p.type });
    for (const c of all.filter((x) => x.parentId === p.id)) {
      out.push({ id: c.id, name: c.name, path: `${p.name} › ${c.name}`, parentId: p.id, type: c.type });
    }
  }
  return out;
}
