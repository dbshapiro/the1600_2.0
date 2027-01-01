import type { Role, UserAccess } from "@/generated/prisma/enums";

/**
 * What people may do in the admin, most powerful first. Each role can do
 * everything the ones after it can. Used by the server and the browser; the
 * checks that count are in src/lib/auth.ts and src/lib/people.ts.
 */
export const ROLES: { id: Role; label: string; about: string }[] = [
  { id: "QUETTAADMIN", label: "Quettaadmin", about: "Owns the site: everything below, plus changing anyone’s role, removing anyone who was invited, and AI settings." },
  { id: "EDIT_SHARE", label: "Edit and sharing", about: "Edits the whole site and invites people. Can change or remove only the people they invited." },
  { id: "EDIT", label: "Edit only", about: "Edits and publishes everything on the site, but can’t invite anyone." },
  { id: "VIEW_DRAFTS", label: "View unpublished drafts only", about: "Reads articles that aren’t published yet. Can’t change anything." },
];

const rank = (role: Role) => ROLES.findIndex((r) => r.id === role);
export const roleLabel = (role: Role) => ROLES[rank(role)].label;
export const atLeast = (role: Role, needed: Role) => rank(role) <= rank(needed);

/** What someone in the Google Group gets the first time, until a quettaadmin changes it. */
export const GROUP_ROLE: Role = "EDIT_SHARE";

export type Me = { userId: string; role: Role };
type Them = { id: string; role: Role; access: UserAccess | null; invitedById: string | null; passwordHash: string | null };

/** The roles someone may give to others: never more than their own. */
export const rolesToGive = (mine: Role) => (atLeast(mine, "EDIT_SHARE") ? ROLES.filter((r) => atLeast(mine, r.id)).map((r) => r.id) : []);

/**
 * May I change this person's role? Never my own: so whoever takes the
 * quettaadmin role from someone still has it, and there's always one left.
 */
export function canManage(me: Me, them: Them) {
  if (them.id === me.userId) return false;
  if (me.role === "QUETTAADMIN") return true;
  return me.role === "EDIT_SHARE" && them.access === "INVITE" && them.invitedById === me.userId && them.role !== "QUETTAADMIN" && !them.passwordHash;
}

/** People in the Google Group are removed there, by IT. */
export const canRemove = (me: Me, them: Them) => them.access === "INVITE" && canManage(me, them);
