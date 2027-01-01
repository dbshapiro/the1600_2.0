"use server";
/**
 * Server actions for Admin → AI settings. Each one checks the session itself
 * (server actions can be called directly, bypassing the page), validates its
 * input with zod, and never returns an API key — only "set, ends in …abcd".
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { AI_SETTINGS_ID, getAiSettings, getPublicAiSettings, testConnection } from "@/lib/ai";
import { keyContext, parseStoredProviders, type PublicSettings, type StoredProviders } from "@/lib/ai/config";
import { encryptSecret, encryptionSecret } from "@/lib/ai/crypto";
import { PROVIDER_CHOICES, PROVIDER_IDS, PROVIDERS, type ProviderChoice, type ProviderId } from "@/lib/ai/providers";

const baseUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "Base URL must start with http:// or https://, e.g. http://localhost:11434/v1");

const model = z
  .string()
  .trim()
  .max(200)
  .regex(/^[A-Za-z0-9._:/@-]*$/, "Model names may only contain letters, digits and . _ : / @ -");

const timeoutSec = z.number().int().min(10, "Timeout must be at least 10 seconds").max(7200, "Timeout can be at most 2 hours").nullable();

const keyChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("keep") }),
  z.object({ action: z.literal("clear") }),
  z.object({ action: z.literal("set"), value: z.string().trim().min(8, "That API key looks too short").max(500) }),
]);

const providerInput = z.object({ model, baseUrl, timeoutSec, key: keyChange });

const saveSchema = z.object({
  provider: z.enum(PROVIDER_CHOICES as [ProviderChoice, ...ProviderChoice[]]),
  providers: z.object(Object.fromEntries(PROVIDER_IDS.map((id) => [id, providerInput])) as Record<ProviderId, typeof providerInput>),
});

export type SaveAiInput = z.input<typeof saveSchema>;
type SaveResult = { ok: true; settings: PublicSettings; warning?: string } | { ok: false; error: string };

function firstIssue(e: z.ZodError) {
  const i = e.issues[0];
  return `${i.path.join(".") || "Input"}: ${i.message}`;
}

export async function saveAiSettings(input: unknown): Promise<SaveResult> {
  const session = await requireAdmin("QUETTAADMIN");
  const r = saveSchema.safeParse(input);
  if (!r.success) return { ok: false, error: firstIssue(r.error) };
  const data = r.data;

  const row = await db.aiSettings.findUnique({ where: { id: AI_SETTINGS_ID } });
  const stored: StoredProviders = parseStoredProviders(row?.providers);
  const next: StoredProviders = {};
  for (const id of PROVIDER_IDS) {
    const p = data.providers[id];
    const prev = stored[id] ?? {};
    let apiKey = prev.apiKey;
    if (p.key.action === "clear") apiKey = undefined;
    if (p.key.action === "set") {
      try {
        apiKey = encryptSecret(p.key.value, keyContext(id), encryptionSecret());
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    }
    next[id] = {
      ...(p.model ? { model: p.model } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(id === "local" && p.baseUrl ? { baseUrl: p.baseUrl } : {}),
      ...(p.timeoutSec ? { timeoutSec: p.timeoutSec } : {}),
    };
  }

  await db.aiSettings.upsert({
    where: { id: AI_SETTINGS_ID },
    update: { provider: data.provider, providers: next, updatedBy: session.email },
    create: { id: AI_SETTINGS_ID, provider: data.provider, providers: next, updatedBy: session.email },
  });
  revalidatePath("/admin/import");
  revalidatePath("/admin/settings/ai");

  const settings = await getPublicAiSettings();
  const active = data.provider === "none" ? null : settings.providers[data.provider];
  const warning = active && !active.ready ? `Saved, but ${PROVIDERS[active.id].label} isn't ready yet: ${active.missing} Imports will use the no-AI rules until it is.` : undefined;
  return { ok: true, settings, warning };
}

const testSchema = z.object({
  provider: z.enum(PROVIDER_IDS as unknown as [ProviderId, ...ProviderId[]]),
  model,
  baseUrl,
  /** A key typed into the form but not saved yet; empty = use the stored/env key. */
  key: z.string().trim().max(500),
});

export type TestResult = { ok: true; latencyMs: number; model: string; keyFrom: string } | { ok: false; error: string };

/** Send a tiny structured request with the form's (possibly unsaved) values. */
export async function testAiConnection(input: unknown): Promise<TestResult> {
  await requireAdmin("QUETTAADMIN");
  const r = testSchema.safeParse(input);
  if (!r.success) return { ok: false, error: firstIssue(r.error) };
  const { provider, key } = r.data;
  const resolved = (await getAiSettings()).providers[provider];
  const info = PROVIDERS[provider];
  const target = {
    id: provider,
    model: r.data.model || resolved.model,
    baseUrl: provider === "local" ? r.data.baseUrl || resolved.baseUrl : "",
    apiKey: key || resolved.apiKey,
  };
  if (info.needsKey && !target.apiKey) {
    return { ok: false, error: resolved.keyUnreadable ? "The stored API key needs re-entering (the server's encryption secret changed)." : "Enter an API key first." };
  }
  if (info.needsBaseUrl && !target.baseUrl) return { ok: false, error: "Enter the local server's base URL first." };
  if (!target.model) return { ok: false, error: "Enter a model name first." };
  // Local servers may need to load the model into memory on the first request.
  const res = await testConnection(target, provider === "local" ? 180_000 : 60_000);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, latencyMs: res.latencyMs, model: res.model, keyFrom: key ? "the key you entered" : resolved.keyFrom === "env" ? "the server environment key" : resolved.keyFrom === "db" ? "the saved key" : "no key" };
}
