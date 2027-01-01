import "server-only";
import type { User } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { db } from "./db";
import { googleConfig, inDomain, passwordLoginOn } from "./google/config";
import { groupMembers } from "./google/group";
import type { GoogleProfile } from "./google/sign-in";
import { canManage, canRemove, GROUP_ROLE, rolesToGive, type Me } from "./roles";

/**
 * Who may use the admin. There are three ways in:
 *   - the school's Google Group, which IT looks after (access = GROUP),
 *   - an invitation from someone who already has access (access = INVITE),
 *   - the backup password login (passwordHash).
 * What they can do once they're in is their role: see roles.ts.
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

export type SignInProblem = "not-invited" | "group-unavailable" | "address-taken";

/** Find or create the account for someone Google has vouched for. */
export async function admit({ sub, email, name }: GoogleProfile): Promise<{ userId: string } | { problem: SignInProblem }> {
  const bySub = await db.user.findUnique({ where: { googleSub: sub } });
  const byEmail = await db.user.findUnique({ where: { email } });
  // Their address changed to one that another account here uses.
  if (bySub && byEmail && bySub.id !== byEmail.id) return { problem: "address-taken" };
  const user = bySub ?? byEmail;
  // Schools reuse addresses, so a different Google account with the same address is a different person.
  const newPerson = !user || (!!user.googleSub && user.googleSub !== sub);
  if (newPerson && user?.passwordHash) return { problem: "address-taken" };

  const group = await groupMembers();
  const inGroup = group.members.includes(email);
  // An invitation belongs to the first person who used it, not to the address. So does a role.
  const invited = user?.access === "INVITE" && !newPerson;
  if (!inGroup && !invited) return { problem: group.error ? "group-unavailable" : "not-invited" };

  // Being in the group replaces an invitation, so when IT removes someone from it, they're out.
  const data = { googleSub: sub, email, name, access: inGroup ? ("GROUP" as const) : ("INVITE" as const), role: newPerson ? GROUP_ROLE : user.role, lastSignInAt: new Date() };
  const saved = user ? await db.user.update({ where: { id: user.id }, data }) : await db.user.create({ data });
  return { userId: saved.id };
}

/** Split what was typed or pasted into addresses. Understands "Name <a@b.org>" lists from Gmail. */
export const readAddresses = (text: string) => [
  ...new Set(text.toLowerCase().split(/[\s,;]+/).map((w) => w.replace(/^<|>$/g, "")).filter((w) => w.includes("@"))),
];

const ADDRESS = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export async function invite(emails: string[], role: Role, me: Me): Promise<{ added: string[]; already: string[] } | { error: string }> {
  if (!rolesToGive(me.role).includes(role)) return { error: "You can’t give someone that role." };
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
    // Only a quettaadmin may open up the password login's account to Google sign-in.
    if (members.includes(email) || user?.access === "INVITE" || (user?.passwordHash && me.role !== "QUETTAADMIN")) {
      already.push(email);
      continue;
    }
    // Clearing googleSub lets whoever has this address now use the invitation.
    const data = { access: "INVITE" as const, invitedById: me.userId, googleSub: null };
    // The password login's account keeps its own role.
    await db.user.upsert({ where: { email }, update: user?.passwordHash ? data : { ...data, role }, create: { ...data, role, email, name: email } });
    added.push(email);
  }
  return { added, already };
}

/** Take an invitation back. Returns false if it isn't there, or isn't theirs to remove. */
export async function removeInvite(id: string, me: Me) {
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !canRemove(me, user)) return false;
  // Someone who also has the password login keeps that.
  if (user.passwordHash) await db.user.update({ where: { id }, data: { access: null, invitedById: null, googleSub: null } });
  else await db.user.delete({ where: { id } });
  return true;
}

/** Change what someone can do. By address, because people in the group can be given a role before they first sign in. */
export async function setRole(email: string, role: Role, me: Me): Promise<boolean> {
  if (!rolesToGive(me.role).includes(role)) return false;
  const user = await db.user.findUnique({ where: { email } });
  if (user) {
    if (!canManage(me, user)) return false;
    await db.user.update({ where: { email }, data: { role } });
    return true;
  }
  if (me.role !== "QUETTAADMIN" || !(await groupMembers()).members.includes(email)) return false;
  await db.user.create({ data: { email, name: email, access: "GROUP", role } });
  return true;
}
