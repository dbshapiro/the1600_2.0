import { getAdminOrNull } from "@/lib/auth";
import { fontCss } from "@/lib/fonts/library";

export const dynamic = "force-dynamic";

/** Stylesheet for the Appearance preview: /api/admin/fonts?family=Lora&family=Inter */
export async function GET(req: Request) {
  if (!(await getAdminOrNull("SITE_EDIT"))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const families = new URL(req.url).searchParams.getAll("family").slice(0, 10);
  return new Response(await fontCss(families), { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" } });
}
