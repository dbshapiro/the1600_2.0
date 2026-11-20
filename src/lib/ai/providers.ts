/**
 * Static facts about each AI provider: names, default models, help text.
 * No secrets and no Node-only imports, so the admin UI (a client component)
 * can import this too.
 */

export const PROVIDER_IDS = ["gemini", "anthropic", "openai", "local"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
/** "none" = AI switched off; imports use the layout rules only. */
export type ProviderChoice = ProviderId | "none";
export const PROVIDER_CHOICES: readonly ProviderChoice[] = [...PROVIDER_IDS, "none"];

export type ProviderInfo = {
  id: ProviderId;
  label: string; // "Claude"
  company: string; // "Anthropic"
  defaultModel: string;
  suggestedModels: { id: string; note: string }[];
  needsKey: boolean;
  needsBaseUrl: boolean;
  /** Where to get a key / how to set the server up. */
  setupHelp: string;
  /** Shown next to the provider: what happens to the uploaded newspaper text. */
  privacy: string;
  /** Cost / speed tradeoffs of the model choice. */
  modelHelp: string;
  envKey?: string;
  envModel: string;
  envBaseUrl?: string;
};

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  gemini: {
    id: "gemini",
    label: "Gemini",
    company: "Google",
    defaultModel: "gemini-2.5-flash",
    suggestedModels: [
      { id: "gemini-2.5-flash", note: "fast, free tier available (default)" },
      { id: "gemini-2.5-pro", note: "more careful, slower, lower free-tier limits" },
      { id: "gemini-2.5-flash-lite", note: "fastest and cheapest, less accurate on busy layouts" },
    ],
    needsKey: true,
    needsBaseUrl: false,
    setupHelp: "Create a key at aistudio.google.com → Get API key.",
    privacy:
      "On Google's free tier, Google may use the uploaded text to improve its products, and people at Google may review it. On a paid (billing-enabled) key it is not used for training.",
    modelHelp:
      "The free tier allows only a few requests per minute, so a big edition may wait for a minute between retries. Model names change over time — if Test connection says the model isn't available, pick a current one from Google AI Studio.",
    envKey: "GEMINI_API_KEY",
    envModel: "GEMINI_MODEL",
  },
  anthropic: {
    id: "anthropic",
    label: "Claude",
    company: "Anthropic",
    defaultModel: "claude-opus-5-5",
    suggestedModels: [
      { id: "claude-opus-5-5", note: "most accurate (default) · $4 / $20 per million input/output tokens" },
      { id: "claude-sonnet-5-5", note: "about half the price of Opus and faster · $2 / $10" },
      { id: "claude-haiku-5-5", note: "much cheaper and fastest, may mis-order busy columns more often · $0.10 / $0.50" },
    ],
    needsKey: true,
    needsBaseUrl: false,
    setupHelp: "Create a key at platform.claude.com → API keys. API use is billed per request (there is no free tier).",
    privacy:
      "By default Anthropic does not use data sent through its API to train models. The text is sent to Anthropic's servers and kept for a limited period under its commercial terms (see Anthropic's privacy policy for current retention).",
    modelHelp:
      "A full edition is a few tens of thousands of words of input but only a short answer (line numbers), so it typically costs well under a dollar on Opus and a few cents on Haiku. Opus is the most reliable at untangling multi-column pages; Sonnet is a good cheaper choice; Haiku is fine for single articles.",
    envKey: "ANTHROPIC_API_KEY",
    envModel: "ANTHROPIC_MODEL",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    company: "OpenAI",
    defaultModel: "gpt-5-mini",
    suggestedModels: [
      { id: "gpt-5-mini", note: "good balance of cost and accuracy (default)" },
      { id: "gpt-5", note: "more accurate, slower and more expensive" },
      { id: "gpt-5-nano", note: "cheapest and fastest, less accurate" },
    ],
    needsKey: true,
    needsBaseUrl: false,
    setupHelp: "Create a key at platform.openai.com → API keys. API use is billed per request.",
    privacy:
      "By default OpenAI does not use data sent through its API to train models. The text is sent to OpenAI's servers and may be kept for a limited period for abuse monitoring (see OpenAI's API data-usage policy).",
    modelHelp:
      "The model must support Structured Outputs (json_schema). Model names change over time — if Test connection says the model isn't available, check the OpenAI model list.",
    envKey: "OPENAI_API_KEY",
    envModel: "OPENAI_MODEL",
  },
  local: {
    id: "local",
    label: "Local server",
    company: "your school's server",
    defaultModel: "qwen2.5:14b",
    suggestedModels: [
      { id: "qwen2.5:14b", note: "Ollama · good at JSON, needs ~10 GB of GPU/RAM" },
      { id: "qwen2.5:7b", note: "Ollama · smaller and faster, weaker on multi-column pages" },
      { id: "llama3.1:8b", note: "Ollama · widely available" },
      { id: "mistral-small", note: "Ollama · 24B, better quality, needs a strong machine" },
    ],
    needsKey: false,
    needsBaseUrl: true,
    setupHelp:
      "Any server with an OpenAI-compatible API works: Ollama (base URL http://localhost:11434/v1), LM Studio (http://localhost:1234/v1), vLLM or llama.cpp server (http://host:8000/v1). The API key is optional — only needed if your server requires one.",
    privacy: "Nothing leaves the school's network: the newspaper text is processed on your own server.",
    modelHelp:
      "Local models are much slower than cloud ones (a full edition can take 5–20 minutes on a CPU-only server) and less accurate at untangling columns — expect to fix more by hand. A model with a long context window (32k+ tokens) is needed for full editions; in Ollama, raise num_ctx. Single articles work best.",
    envKey: "LOCAL_AI_API_KEY",
    envModel: "LOCAL_AI_MODEL",
    envBaseUrl: "LOCAL_AI_BASE_URL",
  },
};

export function providerLabel(p: ProviderChoice) {
  return p === "none" ? "Off" : PROVIDERS[p].label;
}

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === "string" && (PROVIDER_IDS as readonly string[]).includes(v);
}
