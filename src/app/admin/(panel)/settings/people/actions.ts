"use server";
import { revalidatePath } from "next/cache";
import { attempt, type ActionResult } from "@/lib/articles/result";
import { requireAdmin } from "@/lib/auth";
import { invite, readAddresses, removeInvite, setRole } from "@/lib/people";
import { roleLabel, ROLES } from "@/lib/roles";

const readRole = (id: string) => ROLES.find((r) => r.id === id)?.id;

export async function inviteAction(text: string, roleId: string): Promise<ActionResult> {
  const me = await requireAdmin("EDIT_SHARE");
  return attempt(async () => {
    const role = readRole(roleId);
    if (!role) return { ok: false, message: "Choose what they can do." };
    const emails = readAddresses(String(text).slice(0, 20_000));
    if (!emails.length) return { ok: false, message: "Type at least one email address." };
    if (emails.length > 100) return { ok: false, message: "Invite at most 100 people at a time." };
    const r = await invite(emails, role, me);
    if ("error" in r) return { ok: false, message: r.error };
    revalidatePath("/admin/settings/people");
    const parts = [
      r.added.length && `Invited ${r.added.join(", ")} (${roleLabel(role)}). Send them the sign-in link below; the site doesn’t send email.`,
      r.already.length && `Already had access, so nothing changed: ${r.already.join(", ")}.`,
    ];
    return { ok: true, message: parts.filter(Boolean).join(" ") };
  });
}

const NOT_ALLOWED = { ok: false, message: "You can’t change this person. Reload the page to see the latest list." } as const;

export async function setRoleAction(email: string, roleId: string): Promise<ActionResult> {
  const me = await requireAdmin("EDIT_SHARE");
  return attempt(async () => {
    const role = readRole(roleId);
    if (!role || !(await setRole(String(email), role, me))) return NOT_ALLOWED;
    revalidatePath("/admin/settings/people");
    return { ok: true, message: `${email} is now: ${roleLabel(role)}.` };
  });
}

export async function removeAction(id: string): Promise<ActionResult> {
  const me = await requireAdmin("EDIT_SHARE");
  return attempt(async () => {
    if (!(await removeInvite(String(id), me))) return NOT_ALLOWED;
    revalidatePath("/admin/settings/people");
    return { ok: true, message: "Removed. They no longer have access." };
  });
}
