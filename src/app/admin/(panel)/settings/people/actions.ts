"use server";
import { revalidatePath } from "next/cache";
import { attempt, type ActionResult } from "@/lib/articles/result";
import { requireAdmin } from "@/lib/auth";
import { invite, readAddresses, removeInvite } from "@/lib/people";

export async function inviteAction(text: string): Promise<ActionResult> {
  const me = await requireAdmin();
  return attempt(async () => {
    const emails = readAddresses(String(text).slice(0, 20_000));
    if (!emails.length) return { ok: false, message: "Type at least one email address." };
    if (emails.length > 100) return { ok: false, message: "Invite at most 100 people at a time." };
    const r = await invite(emails, me.userId);
    if ("error" in r) return { ok: false, message: r.error };
    revalidatePath("/admin/settings/people");
    const parts = [
      r.added.length && `Invited ${r.added.join(", ")}. Send them the sign-in link below; the site doesn’t send email.`,
      r.already.length && `Already had access: ${r.already.join(", ")}.`,
    ];
    return { ok: true, message: parts.filter(Boolean).join(" ") };
  });
}

export async function removeAction(id: string): Promise<ActionResult> {
  const me = await requireAdmin();
  return attempt(async () => {
    if (!(await removeInvite(String(id), me))) return { ok: false, message: "You can’t remove this person. Reload the page to see the latest list." };
    revalidatePath("/admin/settings/people");
    return { ok: true, message: "Removed. They no longer have access." };
  });
}
