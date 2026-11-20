"use client";
import { useEffect, useState, useTransition } from "react";
import type { Origin, PublicProvider, PublicSettings } from "@/lib/ai/config";
import { PROVIDER_CHOICES, PROVIDER_IDS, PROVIDERS, type ProviderChoice, type ProviderId } from "@/lib/ai/providers";
import { saveAiSettings, testAiConnection, type SaveAiInput } from "./actions";

const input = "w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm";
const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";

type KeyMode = "keep" | "set" | "clear";
type Form = { model: string; baseUrl: string; timeoutSec: string; keyMode: KeyMode; newKey: string };

function formFrom(p: PublicProvider): Form {
  return {
    model: p.modelFrom === "db" ? p.model : "",
    baseUrl: p.baseUrlFrom === "db" ? p.baseUrl : "",
    timeoutSec: p.timeoutFrom === "db" ? String(Math.round(p.timeoutMs / 1000)) : "",
    keyMode: "keep",
    newKey: "",
  };
}
const formsFrom = (s: PublicSettings) => Object.fromEntries(PROVIDER_IDS.map((id) => [id, formFrom(s.providers[id])])) as Record<ProviderId, Form>;

function fromLabel(o: Origin) {
  return o === "env" ? "from server environment" : o === "default" ? "default" : o === "db" ? "saved here" : "";
}

export function AiSettingsEditor({ initial, lastSaved, onVercel }: { initial: PublicSettings; lastSaved: { at: string; by: string } | null; onVercel: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [provider, setProvider] = useState<ProviderChoice>(initial.provider);
  const [forms, setForms] = useState(() => formsFrom(initial));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify({ p: initial.provider, f: formsFrom(initial) }));
  const [status, setStatus] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [test, setTest] = useState<{ kind: "ok" | "error" | "busy"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [testing, startTest] = useTransition();
  const dirty = JSON.stringify({ p: provider, f: forms }) !== savedJson;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (id: ProviderId, patch: Partial<Form>) => setForms((f) => ({ ...f, [id]: { ...f[id], ...patch } }));

  function save() {
    start(async () => {
      setStatus(null);
      const payload: SaveAiInput = {
        provider,
        providers: Object.fromEntries(
          PROVIDER_IDS.map((id) => {
            const f = forms[id];
            const t = f.timeoutSec.trim();
            return [
              id,
              {
                model: f.model,
                baseUrl: f.baseUrl,
                timeoutSec: t ? Number(t) : null,
                key: f.keyMode === "set" ? { action: "set" as const, value: f.newKey } : f.keyMode === "clear" ? { action: "clear" as const } : { action: "keep" as const },
              },
            ];
          }),
        ) as SaveAiInput["providers"],
      };
      if (PROVIDER_IDS.some((id) => forms[id].keyMode === "set" && !forms[id].newKey.trim())) {
        return setStatus({ kind: "error", text: "Type the new API key, or cancel replacing it." });
      }
      if (PROVIDER_IDS.some((id) => forms[id].timeoutSec.trim() && !Number.isFinite(Number(forms[id].timeoutSec)))) {
        return setStatus({ kind: "error", text: "Timeout must be a number of seconds." });
      }
      const r = await saveAiSettings(payload);
      if (!r.ok) return setStatus({ kind: "error", text: r.error });
      const nextForms = formsFrom(r.settings);
      setSettings(r.settings);
      setForms(nextForms);
      setProvider(r.settings.provider);
      setSavedJson(JSON.stringify({ p: r.settings.provider, f: nextForms }));
      setStatus(r.warning ? { kind: "warn", text: r.warning } : { kind: "ok", text: "Saved. New imports use these settings right away." });
    });
  }

  function runTest(id: ProviderId) {
    const f = forms[id];
    setTest({ kind: "busy", text: id === "local" ? "Testing… (a local server may need a minute to load the model)" : "Testing…" });
    startTest(async () => {
      const r = await testAiConnection({ provider: id, model: f.model, baseUrl: f.baseUrl, key: f.keyMode === "set" ? f.newKey : "" });
      setTest(
        r.ok
          ? { kind: "ok", text: `Connected to ${PROVIDERS[id].label} (${r.model}) in ${(r.latencyMs / 1000).toFixed(1)} s using ${r.keyFrom}.` }
          : { kind: "error", text: r.error },
      );
    });
  }

  const current = provider === "none" ? null : settings.providers[provider];

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AI settings</h1>
          <p className="text-sm text-neutral-500">Which AI organizes uploaded PDFs and Word files into articles on the Import page.</p>
        </div>
        <div className="flex items-center gap-3">
          {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
          <button type="button" className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white disabled:opacity-50" disabled={pending || !dirty} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {status && (
        <p
          role="status"
          className={`rounded px-3 py-2 text-sm ${status.kind === "ok" ? "bg-green-50 text-green-800" : status.kind === "warn" ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}
        >
          {status.text}
        </p>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Provider</h2>
        {settings.providerFrom === "env" && provider === settings.provider && (
          <p className="text-xs text-neutral-500">Currently chosen by the server environment (AI_PROVIDER). Saving here overrides it.</p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {PROVIDER_CHOICES.map((id) => {
            const p = id === "none" ? null : settings.providers[id];
            const selected = provider === id;
            return (
              <label
                key={id}
                className={`flex cursor-pointer gap-3 rounded-lg border bg-white p-3 ${selected ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200 hover:border-neutral-400"}`}
              >
                <input
                  type="radio"
                  name="provider"
                  className="mt-1"
                  checked={selected}
                  onChange={() => {
                    setProvider(id);
                    setTest(null);
                  }}
                />
                <span className="space-y-0.5">
                  <span className="block font-medium">
                    {id === "none" ? "Off" : `${PROVIDERS[id].label}`}
                    {id !== "none" && <span className="font-normal text-neutral-500"> · {PROVIDERS[id].company}</span>}
                  </span>
                  <span className="block text-xs text-neutral-500">
                    {id === "none"
                      ? "No AI. Files are split with layout rules only; expect more fixing by hand."
                      : p!.ready
                        ? `Ready · ${p!.model}`
                        : `Not set up: ${p!.missing}`}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {current && (
        <ProviderPanel
          key={current.id}
          p={current}
          form={forms[current.id]}
          onChange={(patch) => set(current.id, patch)}
          onTest={() => runTest(current.id)}
          testing={testing}
          test={test}
          onVercel={onVercel}
        />
      )}
      {provider === "none" && (
        <p className="rounded-lg border bg-white p-4 text-sm text-neutral-600">
          With AI off, nothing is sent to any AI service. Keys saved for other providers are kept, so you can switch back later.
        </p>
      )}

      <p className="text-xs text-neutral-500">
        API keys are stored encrypted and are never shown again after saving — only their last four characters. Values marked “from server environment” come from
        the server&apos;s .env file; anything you save here takes priority.
        Switching providers only affects future imports.{lastSaved && ` Last saved ${lastSaved.at}${lastSaved.by ? ` by ${lastSaved.by}` : ""}.`}
      </p>
    </div>
  );
}

function ProviderPanel({
  p,
  form,
  onChange,
  onTest,
  testing,
  test,
  onVercel,
}: {
  p: PublicProvider;
  form: Form;
  onChange: (patch: Partial<Form>) => void;
  onTest: () => void;
  testing: boolean;
  test: { kind: "ok" | "error" | "busy"; text: string } | null;
  onVercel: boolean;
}) {
  const info = PROVIDERS[p.id];
  const listId = `models-${p.id}`;
  return (
    <section className="space-y-4 rounded-lg border bg-white p-4">
      <div>
        <h2 className="font-medium">
          {info.label} settings <span className="font-normal text-neutral-500">({info.company})</span>
        </h2>
        <p className="mt-1 text-xs text-neutral-500">{info.setupHelp}</p>
      </div>

      <div className="rounded bg-blue-50 px-3 py-2 text-xs text-blue-900">
        <strong>Privacy:</strong> {info.privacy}
      </div>

      {info.needsBaseUrl && (
        <Field label="Server base URL" hint={!form.baseUrl && p.baseUrl ? `Using ${p.baseUrl} (${fromLabel(p.baseUrlFrom)})` : "e.g. http://localhost:11434/v1 for Ollama"}>
          <input className={input} value={form.baseUrl} placeholder={p.baseUrl || "http://localhost:11434/v1"} onChange={(e) => onChange({ baseUrl: e.target.value })} />
        </Field>
      )}

      <Field label={info.needsKey ? "API key" : "API key (optional)"}>
        <KeyControl p={p} form={form} onChange={onChange} />
      </Field>

      <Field label="Model" hint={!form.model ? `Using ${p.model} (${fromLabel(p.modelFrom)})` : undefined}>
        <input className={input} list={listId} value={form.model} placeholder={p.model} onChange={(e) => onChange({ model: e.target.value })} />
        <datalist id={listId}>
          {info.suggestedModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.note}
            </option>
          ))}
        </datalist>
        <ul className="mt-2 space-y-0.5 text-xs text-neutral-600">
          {info.suggestedModels.map((m) => (
            <li key={m.id}>
              <button type="button" className="font-mono text-neutral-900 underline decoration-dotted hover:decoration-solid" onClick={() => onChange({ model: m.id })}>
                {m.id}
              </button>{" "}
              — {m.note}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-neutral-500">{info.modelHelp}</p>
      </Field>

      <Field
        label="Timeout per file (seconds)"
        hint={`${form.timeoutSec ? "" : `Using ${Math.round(p.timeoutMs / 1000)} s (${fromLabel(p.timeoutFrom)}). `}Includes retries. If it runs out, that file falls back to the no-AI rules.${onVercel ? " On Vercel a request is stopped after 300 s regardless." : ""}`}
      >
        <input className={`${input} max-w-[10rem]`} inputMode="numeric" value={form.timeoutSec} placeholder={String(Math.round(p.timeoutMs / 1000))} onChange={(e) => onChange({ timeoutSec: e.target.value.replace(/[^0-9]/g, "") })} />
      </Field>

      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
        <button type="button" className={btn} disabled={testing} onClick={onTest}>
          {testing ? "Testing…" : "Test connection"}
        </button>
        <span className="text-xs text-neutral-500">Sends a tiny request using the values above (saved or not). It doesn&apos;t save anything.</span>
        {test && (
          <p
            role="status"
            className={`w-full rounded px-3 py-2 text-sm ${test.kind === "ok" ? "bg-green-50 text-green-800" : test.kind === "busy" ? "bg-neutral-50 text-neutral-700" : "bg-red-50 text-red-800"}`}
          >
            {test.text}
          </p>
        )}
      </div>
    </section>
  );
}

function KeyControl({ p, form, onChange }: { p: PublicProvider; form: Form; onChange: (patch: Partial<Form>) => void }) {
  if (form.keyMode === "set") {
    return (
      <div className="flex gap-2">
        <input
          className={input}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste the new API key"
          value={form.newKey}
          onChange={(e) => onChange({ newKey: e.target.value })}
        />
        <button type="button" className={btn} onClick={() => onChange({ keyMode: "keep", newKey: "" })}>
          Cancel
        </button>
      </div>
    );
  }
  const stored = p.keyFrom === "db";
  let text: string;
  if (form.keyMode === "clear") text = "The saved key will be removed when you save (a server environment key, if there is one, is then used instead).";
  else if (p.keyUnreadable) text = "A key is saved but can't be read any more (the server's encryption secret changed). Please re-enter it.";
  else if (stored) text = `Set • ends in …${p.keyLast4 || "••••"}`;
  else if (p.keyFrom === "env") text = `From server environment (${PROVIDERS[p.id].envKey}) • ends in …${p.keyLast4 || "••••"}`;
  else text = "Not set";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`text-sm ${p.keyUnreadable && form.keyMode !== "clear" ? "text-red-700" : form.keyMode === "clear" ? "text-amber-800" : "text-neutral-700"}`}>{text}</span>
      <button type="button" className={btn} onClick={() => onChange({ keyMode: "set", newKey: "" })}>
        {stored || p.keyUnreadable ? "Replace" : p.keyFrom === "env" ? "Override" : "Add key"}
      </button>
      {(stored || p.keyUnreadable) && form.keyMode !== "clear" && (
        <button type="button" className={btn} onClick={() => onChange({ keyMode: "clear" })}>
          Clear
        </button>
      )}
      {form.keyMode === "clear" && (
        <button type="button" className={btn} onClick={() => onChange({ keyMode: "keep" })}>
          Undo
        </button>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-sm font-medium">{label}</div>
      {children}
      {hint && <p className="text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}
