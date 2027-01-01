import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { AI_SETTINGS_ID, getPublicAiSettings } from "@/lib/ai";
import { AiSettingsEditor } from "./AiSettingsEditor";

export const metadata = { title: "AI settings" };
export const dynamic = "force-dynamic";

export default async function AiSettingsPage() {
  await requireAdmin("QUETTAADMIN");
  const settings = await getPublicAiSettings();
  const row = await db.aiSettings.findUnique({ where: { id: AI_SETTINGS_ID }, select: { updatedAt: true, updatedBy: true } });
  return (
    <AiSettingsEditor
      initial={settings}
      lastSaved={row ? { at: row.updatedAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }), by: row.updatedBy } : null}
      onVercel={Boolean(process.env.VERCEL)}
    />
  );
}
