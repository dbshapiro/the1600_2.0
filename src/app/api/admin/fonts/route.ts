import { getAdminOrNull } from "@/lib/auth";
import { fontCss } from "@/lib/fonts/library";

export const dynamic = "force-dynamic";

/** Stylesheet for the Appearance preview and the site editor: /api/admin/fonts?family=Lora&family=Inter */
export async function GET(req: Request) {
  if (!(await getAdminOrNull())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const families = new URL(req.url).searchParams.getAll("family").slice(0, 80);
  return new Response(await fontCss(families), { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" } });
}
