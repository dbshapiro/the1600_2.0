"use client";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { Flash, btnPrimary, btnSecondary, card, inputCls } from "@/components/admin/ui";
import type { ActionResult } from "@/lib/articles/result";
import { inviteAction, removeAction } from "./actions";

type Invited = { id: string; email: string; name: string; invitedBy: string | null; lastSignIn: string | null; removable: boolean };

export function PeopleEditor({ domains, signInUrl, invited }: { domains: string[]; signInUrl: string; invited: Invited[] }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const run = (action: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const r = await action();
      setMsg({ ok: r.ok, text: r.message ?? "Done." });
      if (r.ok) after?.();
    });

  return (
    <>
      <form
        className={`${card} space-y-3 p-4`}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => inviteAction(text), () => setText(""));
        }}
      >
        <label className="block text-sm">
          <span className="mb-1 block font-semibold">Invite people from your school</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder={`name@${domains[0]}`}
            className={inputCls}
          />
        </label>
        <p className="text-sm text-neutral-600">
          You can enter several addresses at once. Everyone you invite can edit the whole site and invite others.
        </p>
        <button disabled={pending || !text.trim()} className={btnPrimary}>
          {pending ? "Working…" : "Invite"}
        </button>
        <Flash msg={msg} />
        <div className="flex flex-wrap items-center gap-3 border-t pt-3 text-sm">
          <span>
            Sign-in link: <code className="break-all">{signInUrl}</code>
          </span>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => navigator.clipboard.writeText(signInUrl).then(() => setCopied(true), () => setCopied(false))}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      </form>

      <section className="space-y-2">
        <h2 className="font-semibold">Invited ({invited.length})</h2>
        {invited.length === 0 && <p className="text-sm text-neutral-600">Nobody has been invited yet.</p>}
        {invited.length > 0 && (
          <ul className={`${card} divide-y text-sm`}>
            {invited.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <div>
                  {p.name && <span className="font-medium">{p.name} </span>}
                  <span className="text-neutral-600">{p.email}</span>
                  <p className="text-xs text-neutral-500">
                    {p.invitedBy ? `Invited by ${p.invitedBy}` : "Invited"} ·{" "}
                    {p.lastSignIn ? `last signed in ${p.lastSignIn}` : "hasn’t signed in yet"}
                  </p>
                </div>
                {p.removable && (
                  <ConfirmButton
                    label={`Remove ${p.email}`}
                    question={<>Remove {p.email}? They lose access right away. Their articles stay.</>}
                    confirmLabel="Yes, remove"
                    pending={pending}
                    onConfirm={() => run(() => removeAction(p.id))}
                  >
                    Remove
                  </ConfirmButton>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-neutral-600">
          You can remove people you invited. People in the Google Group, and anyone using the backup password, can remove
          anyone on this list.
        </p>
      </section>
    </>
  );
}
