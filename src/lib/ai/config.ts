/**
 * Working out which AI provider to use and with which settings.
 *
 * Two places can configure it:
 *   1. the AiSettings row (edited in Admin → AI settings), and
 *   2. environment variables (GEMINI_API_KEY, AI_PROVIDER, …), so existing
 *      deployments keep working with nothing in the database.
 * For every individual value the database wins; if it's empty we fall back
 * to the environment, then to a built-in default.
 *
 * This file is pure (no database, no network) so it can be unit-tested.
 */
import { z } from "zod";
import { PROVIDER_CHOICES, PROVIDER_IDS, PROVIDERS, type ProviderChoice, type ProviderId } from "./providers";

/** What one provider's slot in AiSettings.providers (JSON) holds. apiKey is ENCRYPTED. */
export const storedProviderSchema = z.object({
  model: z.string().optional(),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  timeoutSec: z.number().positive().optional(),
});
export type StoredProvider = z.infer<typeof storedProviderSchema>;
export type StoredProviders = Partial<Record<ProviderId, StoredProvider>>;

export type StoredSettings = { provider: string; providers: unknown } | null;

/** Parse the JSON column defensively: unknown/invalid entries are ignored, not fatal. */
export function parseStoredProviders(json: unknown): StoredProviders {
  const out: StoredProviders = {};
  if (!json || typeof json !== "object") return out;
  for (const id of PROVIDER_IDS) {
    const r = storedProviderSchema.safeParse((json as Record<string, unknown>)[id]);
    if (r.success) out[id] = r.data;
  }
  return out;
}

export type Origin = "db" | "env" | "default" | "none";

export type ResolvedProvider = {
  id: ProviderId;
  model: string;
  modelFrom: Origin;
  /** Decrypted key — server only, never send to the browser (see toPublic). */
  apiKey: string | null;
  keyFrom: Origin;
  /** A key is stored but can't be decrypted (the encryption secret changed). */
  keyUnreadable: boolean;
  baseUrl: string;
  baseUrlFrom: Origin;
  timeoutMs: number;
  timeoutFrom: Origin;
  /** Everything needed to make a request is present. */
  ready: boolean;
  /** Why it isn't ready, for the UI. */
  missing: string;
};

export type ResolvedSettings = {
  provider: ProviderChoice;
  providerFrom: Origin;
  providers: Record<ProviderId, ResolvedProvider>;
};

type Env = Record<string, string | undefined>;
type Decrypt = (stored: string, context: string) => string | null;

export const keyContext = (id: ProviderId) => `ai:${id}`;

/** Default total time allowed per file (incl. retries). Vercel kills requests at 300 s. */
export function defaultTimeoutMs(id: ProviderId, env: Env): number {
  const specific = id === "gemini" ? Number(env.GEMINI_TIMEOUT_MS) : NaN;
  if (Number.isFinite(specific) && specific > 0) return specific;
  const general = Number(env.AI_TIMEOUT_MS);
  if (Number.isFinite(general) && general > 0) return general;
  return env.VERCEL ? 270_000 : 900_000;
}

const clean = (v: string | undefined) => v?.trim() || "";

export function resolveProvider(id: ProviderId, stored: StoredProvider | undefined, env: Env, decrypt: Decrypt): ResolvedProvider {
  const info = PROVIDERS[id];
  const pick = (dbVal: string | undefined, envName: string | undefined, fallback: string): [string, Origin] => {
    if (clean(dbVal)) return [clean(dbVal), "db"];
    if (envName && clean(env[envName])) return [clean(env[envName]), "env"];
    return [fallback, fallback ? "default" : "none"];
  };
  const [model, modelFrom] = pick(stored?.model, info.envModel, info.defaultModel);
  const [baseUrl, baseUrlFrom] = id === "local" ? pick(stored?.baseUrl, info.envBaseUrl, "") : ["", "none" as Origin];

  let apiKey: string | null = null;
  let keyFrom: Origin = "none";
  let keyUnreadable = false;
  if (stored?.apiKey) {
    apiKey = decrypt(stored.apiKey, keyContext(id));
    if (apiKey) keyFrom = "db";
    else keyUnreadable = true;
  }
  if (!apiKey && info.envKey && clean(env[info.envKey])) {
    apiKey = clean(env[info.envKey]);
    keyFrom = "env";
  }

  const timeoutMs = stored?.timeoutSec ? stored.timeoutSec * 1000 : defaultTimeoutMs(id, env);
  const timeoutFrom: Origin = stored?.timeoutSec ? "db" : "default";

  let missing = "";
  if (info.needsKey && !apiKey) missing = keyUnreadable ? "The stored API key needs re-entering (the server's encryption secret changed)." : "No API key is set.";
  else if (info.needsBaseUrl && !baseUrl) missing = "No server base URL is set.";
  else if (!model) missing = "No model is set.";

  return { id, model, modelFrom, apiKey, keyFrom, keyUnreadable, baseUrl, baseUrlFrom, timeoutMs, timeoutFrom, ready: !missing, missing };
}

export function resolveSettings(row: StoredSettings, env: Env, decrypt: Decrypt): ResolvedSettings {
  const stored = parseStoredProviders(row?.providers);
  const providers = Object.fromEntries(PROVIDER_IDS.map((id) => [id, resolveProvider(id, stored[id], env, decrypt)])) as Record<ProviderId, ResolvedProvider>;

  const isChoice = (v: string): v is ProviderChoice => (PROVIDER_CHOICES as readonly string[]).includes(v);
  let provider: ProviderChoice;
  let providerFrom: Origin;
  const dbChoice = clean(row?.provider);
  const envChoice = clean(env.AI_PROVIDER).toLowerCase();
  if (isChoice(dbChoice)) [provider, providerFrom] = [dbChoice, "db"];
  else if (isChoice(envChoice)) [provider, providerFrom] = [envChoice, "env"];
  else if (envChoice === "claude") [provider, providerFrom] = ["anthropic", "env"];
  // Older setups: just GEMINI_API_KEY in .env meant "use Gemini".
  else if (providers.gemini.ready) [provider, providerFrom] = ["gemini", "default"];
  else [provider, providerFrom] = ["none", "default"];

  return { provider, providerFrom, providers };
}

/** The provider imports should use right now, or null for "no AI". */
export function activeProvider(s: ResolvedSettings): ResolvedProvider | null {
  if (s.provider === "none") return null;
  const p = s.providers[s.provider];
  return p.ready ? p : null;
}

// ---------- what the browser may see ----------

export type PublicProvider = Omit<ResolvedProvider, "apiKey"> & { keySet: boolean; keyLast4: string };
export type PublicSettings = { provider: ProviderChoice; providerFrom: Origin; providers: Record<ProviderId, PublicProvider> };

export function last4(key: string) {
  return key.length >= 12 ? key.slice(-4) : "";
}

export function toPublic(s: ResolvedSettings): PublicSettings {
  const providers = {} as Record<ProviderId, PublicProvider>;
  for (const id of PROVIDER_IDS) {
    const { apiKey, ...rest } = s.providers[id];
    providers[id] = { ...rest, keySet: !!apiKey, keyLast4: apiKey ? last4(apiKey) : "" };
  }
  return { provider: s.provider, providerFrom: s.providerFrom, providers };
}
