import { getAdminOrNull } from "@/lib/auth";
import { exportArticle } from "@/lib/export/archive";

export const dynamic = "force-dynamic";

/** Download one article as a single file: ?format=pdf | rtf | txt | json */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const format = new URL(req.url).searchParams.get("format");
  if (format !== "pdf" && format !== "rtf" && format !== "txt" && format !== "json") {
    return Response.json({ error: "Unknown format" }, { status: 400 });
  }
  const file = await exportArticle((await params).id, format);
  if (!file) return Response.json({ error: "Article not found" }, { status: 404 });
  return new Response(file.data as BodyInit, {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
