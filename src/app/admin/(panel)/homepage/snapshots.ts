import "server-only";
import { db } from "@/lib/db";

export type SnapshotSummary = { id: string; name: string; createdAt: string; blockCount: number };

/** Newest snapshots first, with how many blocks each holds. */
export async function listSnapshots(): Promise<SnapshotSummary[]> {
  const rows = await db.homepageSnapshot.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  return rows.map((s) => {
    const blocks = (s.layout as { blocks?: unknown } | null)?.blocks;
    return {
      id: s.id,
      name: s.name,
      createdAt: s.createdAt.toISOString(),
      blockCount: Array.isArray(blocks) ? blocks.length : 0,
    };
  });
}
