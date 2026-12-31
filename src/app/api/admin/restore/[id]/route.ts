import { getAdminOrNull } from "@/lib/auth";
import { db } from "@/lib/db";
import { closeArchive, openArchive, restoreArchive } from "@/lib/export/restore";
import { storeRestoredFile } from "@/lib/export/store";
import { discardUpload, uploadPath } from "@/lib/export/upload";
import { revalidateSite } from "@/lib/revalidate";

export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/** Look at an uploaded backup ({ action: "check" }, changes nothing) or load it ({ action: "restore" }). */
export async function POST(req: Request, { params }: Params) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Your login expired. Sign in again." }, { status: 401 });
  const { id } = await params;
  const file = uploadPath(id);
  const { action } = await req.json().catch(() => ({ action: null }));
  if (!file || (action !== "check" && action !== "restore")) return Response.json({ error: "Invalid request" }, { status: 400 });

  try {
    const archive = await openArchive(file);
    try {
      const result = await restoreArchive(archive, db, storeRestoredFile, { dryRun: action === "check" });
      if (action === "restore") {
        await discardUpload(id);
        revalidateSite();
      }
      return Response.json({ label: archive.label, exportedAt: archive.exportedAt, damaged: archive.damaged.length, ...result });
    } finally {
      await closeArchive(archive);
    }
  } catch (e) {
    console.error("Restore failed:", e);
    const fromDatabase = (e as Error).name?.startsWith("PrismaClient");
    const error = fromDatabase ? "The backup couldn't be loaded. The details are in the server's log." : (e as Error).message;
    return Response.json({ error: `${error} Nothing on the site was changed.` }, { status: 400 });
  }
}

/** Cancelled: throw the upload away. */
export async function DELETE(_req: Request, { params }: Params) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  await discardUpload((await params).id);
  return Response.json({ ok: true });
}
