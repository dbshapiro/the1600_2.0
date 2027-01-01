import "server-only";
import type { User } from "@/generated/prisma/client";
import { db } from "./db";
import { googleConfig, inDomain, passwordLoginOn } from "./google/config";
import { groupMembers } from "./google/group";
import type { GoogleProfile } from "./google/sign-in";

/**
 * Who may use the admin. There are three ways in:
 *   - the school's Google Group, which IT looks after (access = GROUP),
 *   - an invitation from someone who already has access (access = INVITE),
 *   - the backup password login (passwordHash).
 * Everyone can edit the site and invite people. "Managers", who came in through
 * the group or the password, can also remove anyone who was invited.
 */
export type Via = "google" | "password";
type Person = Pick<User, "email" | "access" | "passwordHash">;

/** Checked on every request, so taking someone's access away works without waiting for their login to run out. */
export async function mayEnter(user: Person, via: Via) {
  if (via === "password") return !!user.passwordHash && passwordLoginOn();
  const google = googleConfig();
  if (!google || !inDomain(user.email, google.domains)) return false;
  if (user.access === "GROUP") return (await groupMembers()).members.includes(user.email);
  return user.access === "INVITE";
}

export const isManager = (user: Pick<User, "access">, via: Via) => via === "password" || user.access === "GROUP";

export const canRemove = (me: { userId: string; manager: boolean }, them: Pick<User, "id" | "access" | "invitedById">) =>
  them.access === "INVITE" && them.id !== me.userId && (me.manager || them.invitedById === me.userId);

export type SignInProblem = "not-invited" | "group-unavailable" | "address-taken";

/** Find or create the account for someone Google has vouched for. */
export async function admit({ sub, email, name }: GoogleProfile): Promise<{ userId: string } | { problem: SignInProblem }> {
  const bySub = await db.user.findUnique({ where: { googleSub: sub } });
  const byEmail = await db.user.findUnique({ where: { email } });
  // Their address changed to one that another account here uses.
  if (bySub && byEmail && bySub.id !== byEmail.id) return { problem: "address-taken" };
  const user = bySub ?? byEmail;

  const group = await groupMembers();
  const inGroup = group.members.includes(email);
  // Schools reuse addresses. An invitation belongs to the first person who used it, not to the address.
  const invited = user?.access === "INVITE" && (!user.googleSub || user.googleSub === sub);
  if (!inGroup && !invited) return { problem: group.error ? "group-unavailable" : "not-invited" };

  // Being in the group replaces an invitation, so when IT removes someone from it, they're out.
  const data = { googleSub: sub, email, name, access: inGroup ? ("GROUP" as const) : ("INVITE" as const), lastSignInAt: new Date() };
  const saved = user ? await db.user.update({ where: { id: user.id }, data }) : await db.user.create({ data });
  return { userId: saved.id };
}

/** Split what was typed or pasted into addresses. Understands "Name <a@b.org>" lists from Gmail. */
export const readAddresses = (text: string) => [
  ...new Set(text.toLowerCase().split(/[\s,;]+/).map((w) => w.replace(/^<|>$/g, "")).filter((w) => w.includes("@"))),
];

const ADDRESS = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export async function invite(emails: string[], invitedById: string): Promise<{ added: string[]; already: string[] } | { error: string }> {
  const google = googleConfig();
  if (!google) return { error: "Google sign-in isn’t set up yet, so nobody can be invited." };
  const where = google.domains.map((d) => `@${d}`).join(" or ");
  const bad = emails.filter((e) => !ADDRESS.test(e) || !inDomain(e, google.domains));
  if (bad.length) return { error: `You can only invite school addresses ending in ${where}. Check: ${bad.join(", ")}` };

  const { members } = await groupMembers();
  const existing = await db.user.findMany({ where: { email: { in: emails } } });
  const added: string[] = [];
  const already: string[] = [];
  for (const email of emails) {
    const user = existing.find((u) => u.email === email);
    if (members.includes(email) || user?.access === "INVITE") {
      already.push(email);
      continue;
    }
    // Clearing googleSub lets whoever has this address now use the invitation.
    const data = { access: "INVITE" as const, invitedById, googleSub: null };
    await db.user.upsert({ where: { email }, update: data, create: { ...data, email, name: email } });
    added.push(email);
  }
  return { added, already };
}

/** Take an invitation back. Returns false if it isn't there, or isn't theirs to remove. */
export async function removeInvite(id: string, me: { userId: string; manager: boolean }) {
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !canRemove(me, user)) return false;
  // Someone who also has the password login keeps that.
  if (user.passwordHash) await db.user.update({ where: { id }, data: { access: null, invitedById: null, googleSub: null } });
  else await db.user.delete({ where: { id } });
  return true;
}
