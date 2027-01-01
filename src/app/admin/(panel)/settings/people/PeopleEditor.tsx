"use client";
import { useState, useTransition } from "react";
import type { Role } from "@/generated/prisma/enums";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { Flash, btnPrimary, btnSecondary, card, inputCls } from "@/components/admin/ui";
import type { ActionResult } from "@/lib/articles/result";
import { roleLabel } from "@/lib/roles";
import { inviteAction, removeAction, setRoleAction } from "./actions";

export type Person = { id: string; email: string; name: string; role: Role; note: string; you: boolean; canChange: boolean; canRemove: boolean };
type List = { title: string; about: string; empty: string; error?: string; people: Person[] };
type Run = (action: () => Promise<ActionResult>, after?: () => void) => void;

export function PeopleEditor({ invites, roles, lists }: { invites: { domains: string[]; signInUrl: string } | null; roles: Role[]; lists: List[] }) {
  // Messages show where the click was: in the invite box, or above the list.
  const [msg, setMsg] = useState<{ ok: boolean; text: string; at: string } | null>(null);
  const [pending, start] = useTransition();
  const runAt =
    (at: string): Run =>
    (action, after) =>
      start(async () => {
        setMsg(null);
        const r = await action();
        setMsg({ ok: r.ok, text: r.message ?? "Done.", at });
        if (r.ok) after?.();
      });

  return (
    <>
      {invites && <InviteForm {...invites} roles={roles} pending={pending} run={runAt("invite")} msg={msg?.at === "invite" ? msg : null} />}
      {lists.map((list) => (
        <section key={list.title} className="space-y-2">
          <h2 className="font-semibold">
            {list.title} ({list.people.length})
          </h2>
          <p className="text-sm text-neutral-600">{list.people.length || list.error ? list.about : list.empty || list.about}</p>
          {list.error && (
            <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
              {list.error}
            </p>
          )}
          <Flash msg={msg?.at === list.title ? msg : null} />
          {list.people.length > 0 && (
            <ul className={`${card} divide-y text-sm`}>
              {list.people.map((p) => (
                <PersonRow key={p.id} person={p} roles={roles} pending={pending} run={runAt(list.title)} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

function InviteForm({
  domains,
  signInUrl,
  roles,
  pending,
  run,
  msg,
}: {
  domains: string[];
  signInUrl: string;
  roles: Role[];
  pending: boolean;
  run: Run;
  msg: { ok: boolean; text: string } | null;
}) {
  const [text, setText] = useState("");
  const [role, setRole] = useState<Role>("EDIT");
  const [copied, setCopied] = useState(false);
  return (
    <form
      className={`${card} space-y-3 p-4`}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => inviteAction(text, role), () => setText(""));
      }}
    >
      <label className="block text-sm">
        <span className="mb-1 block font-semibold">Invite people from your school</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={`name@${domains[0]}`} className={inputCls} />
      </label>
      <p className="text-sm text-neutral-600">You can enter several addresses at once.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm">
          <span className="mb-1 block">Role</span>
          <RoleSelect value={role} roles={roles} onChange={setRole} />
        </label>
        <button disabled={pending || !text.trim()} className={btnPrimary}>
          {pending ? "Working…" : "Invite"}
        </button>
      </div>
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
  );
}

function PersonRow({ person: p, roles, pending, run }: { person: Person; roles: Role[]; pending: boolean; run: Run }) {
  const [chosen, setChosen] = useState<Role | null>(null); // picked in the menu, but not saved yet
  const change = chosen && chosen !== p.role ? chosen : null;
  return (
    <li className="space-y-2 px-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {p.name && <span className="font-medium">{p.name} </span>}
          <span className="break-all text-neutral-600">{p.email}</span>
          {p.you && <span className="text-neutral-600"> (you)</span>}
          {p.note && <p className="text-xs text-neutral-500">{p.note}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {p.canChange ? (
            <RoleSelect label={`Role for ${p.email}`} value={change ?? p.role} roles={roles} disabled={pending} onChange={setChosen} />
          ) : (
            <span className="text-neutral-600">{roleLabel(p.role)}</span>
          )}
          {p.canRemove && !change && (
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
        </div>
      </div>
      {change && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className={change === "QUETTAADMIN" ? "text-amber-800" : "text-neutral-600"}>
            {change === "QUETTAADMIN"
              ? "They’ll own the site too, and could change or remove your access."
              : `Change from “${roleLabel(p.role)}” to “${roleLabel(change)}”?`}
          </span>
          <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(() => setRoleAction(p.email, change), () => setChosen(null))}>
            {change === "QUETTAADMIN" ? "Make quettaadmin" : "Save"}
          </button>
          <button type="button" disabled={pending} className={btnSecondary} onClick={() => setChosen(null)}>
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

function RoleSelect({ value, roles, onChange, label, disabled }: { value: Role; roles: Role[]; onChange: (role: Role) => void; label?: string; disabled?: boolean }) {
  return (
    <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Role)} className="rounded border bg-white px-2 py-2 text-sm">
      {roles.map((id) => (
        <option key={id} value={id}>
          {roleLabel(id)}
        </option>
      ))}
    </select>
  );
}
