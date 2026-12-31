import { Readable } from "stream";
import { getAdminOrNull } from "@/lib/auth";
import { exportArchive } from "@/lib/export/archive";
import { READABLE_FORMATS, type Scope } from "@/lib/export/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Download a zip. Links are built by the Export page:
 *   ?scope=all | edition&id=… | category&id=… | articles&id=a,b,c
 *   &formats=pdf,rtf,txt  &drafts=1  &imports=1
 */
export async function GET(req: Request) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const scope = parseScope(q.get("scope"), q.get("id"));
  if (!scope) return Response.json({ error: "Choose what to export" }, { status: 400 });

  const wanted = (q.get("formats") ?? "").split(",");
  const zip = await exportArchive({
    scope,
    formats: READABLE_FORMATS.filter((f) => wanted.includes(f)),
    includeDrafts: q.get("drafts") === "1",
    includeImports: q.get("imports") === "1",
  });
  if (!zip) return Response.json({ error: "That edition or section no longer exists" }, { status: 404 });
  return new Response(Readable.toWeb(zip.stream) as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zip.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

function parseScope(type: string | null, id: string | null): Scope | null {
  if (type === "all") return { type };
  if (!id) return null;
  if (type === "edition" || type === "category") return { type, id };
  if (type === "articles") return { type, ids: id.split(",").filter(Boolean) };
  return null;
}
