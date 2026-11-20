import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** GET /api/health → 200 {"ok":true} when the app can reach its database. Used by Docker's healthcheck. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false, error: "database unreachable" }, { status: 503 });
  }
}
