import { getAdminOrNull } from "@/lib/auth";
import { addPiece, startUpload } from "@/lib/export/upload";

/**
 * Upload a backup in pieces:
 *   POST ?name=backup.zip          → { id }
 *   POST ?id=…&offset=0  + bytes   → { ok }   (repeat until done)
 * Then check or restore it with /api/admin/restore/[id].
 */
export async function POST(req: Request) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Your login expired. Sign in again." }, { status: 401 });
  const q = new URL(req.url).searchParams;
  try {
    const id = q.get("id");
    if (!id) return Response.json({ id: await startUpload(q.get("name") ?? "") });
    await addPiece(id, Number(q.get("offset")), new Uint8Array(await req.arrayBuffer()));
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
