import "server-only";
/**
 * Server-side entry points for AI settings: read the AiSettings row, resolve it
 * against the environment, and expose what imports and the admin UI need.
 * See config.ts for the resolution rules and crypto.ts for key encryption.
 */
import { db } from "@/lib/db";
import { activeProvider, resolveSettings, toPublic, type ResolvedProvider, type ResolvedSettings } from "./config";
import { decryptSecret } from "./crypto";
import { PROVIDERS, providerLabel } from "./providers";

export const AI_SETTINGS_ID = "ai";

export async function getAiSettings(): Promise<ResolvedSettings> {
  let row: { provider: string; providers: unknown } | null = null;
  try {
    row = await db.aiSettings.findUnique({ where: { id: AI_SETTINGS_ID }, select: { provider: true, providers: true } });
  } catch (e) {
    // e.g. migration not applied yet: behave like before (env only).
    console.error("[ai] couldn't read AI settings, using environment only:", (e as Error).message);
  }
  return resolveSettings(row, process.env, (stored, ctx) => {
    try {
      return decryptSecret(stored, ctx);
    } catch {
      return null; // no encryption secret configured
    }
  });
}

/** The provider imports should use now, or null when AI is off / not set up. */
export async function getActiveAi(): Promise<ResolvedProvider | null> {
  return activeProvider(await getAiSettings());
}

export async function aiConfigured() {
  return (await getActiveAi()) !== null;
}

/** "Claude (claude-opus-5-5)" — for UI text. */
export function aiDisplayName(p: ResolvedProvider) {
  return `${PROVIDERS[p.id].label} (${p.model})`;
}

/** One line for the Import page: which AI is used and what that means for privacy. */
export async function aiStatusForImport(): Promise<{ active: boolean; text: string }> {
  const s = await getAiSettings();
  const p = activeProvider(s);
  if (p) {
    const info = PROVIDERS[p.id];
    return { active: true, text: `AI organizing via ${info.label} (${p.model}). ${info.privacy}` };
  }
  if (s.provider !== "none") {
    const why = s.providers[s.provider].missing;
    return { active: false, text: `AI is set to ${providerLabel(s.provider)}, but it isn't ready: ${why} Files are parsed with layout rules only until that's fixed in AI settings.` };
  }
  return { active: false, text: "AI organizing is off, so files are parsed with layout rules only — expect to fix paragraph order and splits by hand." };
}

export async function getPublicAiSettings() {
  return toPublic(await getAiSettings());
}

export { generateStructured, testConnection } from "./generate";
export { AiError } from "./errors";
