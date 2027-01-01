import { beforeEach, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string; email: string };
const state = vi.hoisted(() => ({ users: [] as Row[], members: [] as string[], error: null as string | null }));
vi.mock("./google/group", () => ({ groupMembers: async () => ({ members: state.members, error: state.error }) }));
vi.mock("./db", () => {
  const find = (where: object) => state.users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v));
  const user = {
    findUnique: async ({ where }: { where: object }) => find(where) ?? null,
    findMany: async ({ where }: { where: { email: { in: string[] } } }) => state.users.filter((u) => where.email.in.includes(u.email)),
    create: async ({ data }: { data: object }) => {
      const row = { id: `u${state.users.length + 1}`, access: null, passwordHash: null, googleSub: null, invitedById: null, ...data } as unknown as Row;
      state.users.push(row);
      return row;
    },
    update: async ({ where, data }: { where: object; data: object }) => Object.assign(find(where)!, data),
    upsert: async (a: { where: object; update: object; create: object }) => (find(a.where) ? user.update({ where: a.where, data: a.update }) : user.create({ data: a.create })),
    delete: async ({ where }: { where: object }) => void state.users.splice(state.users.indexOf(find(where)!), 1),
  };
  return { db: { user } };
});
import { admit, invite as inviteAs, mayEnter, readAddresses, removeInvite, setRole } from "./people";
import { atLeast, canManage, canRemove, rolesToGive } from "./roles";

const boss = { userId: "u0", role: "QUETTAADMIN" as const };
const sharer = { userId: "s", role: "EDIT_SHARE" as const };
const invite = (emails: string[]) => inviteAs(emails, "EDIT", boss);

const google = (email: string, sub = `sub-${email}`) => ({ sub, email, name: "Name" });
const get = (email: string) => state.users.find((u) => u.email === email) as never as Parameters<typeof mayEnter>[0] & Row;

beforeEach(() => {
  Object.assign(state, { users: [], members: [], error: null });
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "s");
  vi.stubEnv("GOOGLE_DOMAIN", "school.org");
  vi.stubEnv("SITE_URL", "https://x");
  vi.stubEnv("PASSWORD_LOGIN", "");
});

it("turns away school accounts that are neither in the group nor invited", async () => {
  expect(await admit(google("eve@school.org"))).toEqual({ problem: "not-invited" });
  state.error = "down";
  expect(await admit(google("eve@school.org"))).toEqual({ problem: "group-unavailable" });
  expect(state.users).toEqual([]);
});

it("lets group members in, and out again when IT removes them, even if they had been invited", async () => {
  await invite(["ana@school.org"]);
  state.members = ["ana@school.org"];
  expect(await admit(google("ana@school.org"))).toHaveProperty("userId");
  expect(await mayEnter(get("ana@school.org"), "google")).toBe(true);
  state.members = [];
  expect(await mayEnter(get("ana@school.org"), "google")).toBe(false);
  expect(await admit(google("ana@school.org"))).toEqual({ problem: "not-invited" });
});

it("lets invited people in until they're removed", async () => {
  expect(await invite(["bo@school.org", "ana@school.org"])).toEqual({ added: ["bo@school.org", "ana@school.org"], already: [] });
  expect(await invite(["bo@school.org"])).toEqual({ added: [], already: ["bo@school.org"] });
  await admit(google("bo@school.org"));
  const bo = get("bo@school.org");
  expect(await mayEnter(bo, "google")).toBe(true);
  expect(await mayEnter(bo, "password")).toBe(false);
  expect(await removeInvite(bo.id, { userId: "someone", role: "SITE_EDIT" })).toBe(false);
  expect(await removeInvite(bo.id, { userId: "u0", role: "EDIT_SHARE" })).toBe(true);
  expect(get("bo@school.org")).toBeUndefined();
});

it("doesn't pass an invitation on when the school gives the address to someone else", async () => {
  await invite(["bo@school.org"]);
  await admit(google("bo@school.org", "first"));
  expect(await admit(google("bo@school.org", "second"))).toEqual({ problem: "not-invited" });
});

it("follows someone whose address changes", async () => {
  await invite(["bo@school.org"]);
  await admit(google("bo@school.org", "1"));
  await admit(google("bo.new@school.org", "1"));
  expect(state.users.map((u) => u.email)).toEqual(["bo.new@school.org"]);
});

it("invites only school addresses", async () => {
  for (const bad of ["a@gmail.com", "a@evil-school.org", "a@school.org.evil.com", "a@b@school.org"]) expect(await invite([bad])).toHaveProperty("error");
  expect(state.users).toEqual([]);
});

it("keeps the password login apart from Google access", async () => {
  state.users = [{ id: "u1", email: "admin@school.org", passwordHash: "x", access: null, googleSub: null }];
  const admin = get("admin@school.org");
  expect(await mayEnter(admin, "password")).toBe(true);
  expect(await admit(google("admin@school.org"))).toEqual({ problem: "not-invited" });
  vi.stubEnv("PASSWORD_LOGIN", "off");
  expect(await mayEnter(admin, "password")).toBe(false);
});

it("ranks the roles", () => {
  expect(atLeast("QUETTAADMIN", "EDIT_SHARE")).toBe(true);
  expect(atLeast("EDIT", "EDIT")).toBe(true);
  expect(atLeast("EDIT", "EDIT_SHARE")).toBe(false);
  expect(atLeast("VIEW_DRAFTS", "EDIT")).toBe(false);
  expect(rolesToGive("EDIT_SHARE")).toEqual(["EDIT_SHARE", "SITE_EDIT", "EDIT", "VIEW_DRAFTS"]);
  expect(rolesToGive("SITE_EDIT")).toEqual([]);
  expect(atLeast("SITE_EDIT", "EDIT")).toBe(true);
  expect(atLeast("EDIT", "SITE_EDIT")).toBe(false);
  expect(rolesToGive("EDIT")).toEqual([]);
  expect(rolesToGive("VIEW_DRAFTS")).toEqual([]);
});

it("decides who can manage whom", () => {
  const them = { id: "b", role: "EDIT" as const, access: "INVITE" as const, passwordHash: null };
  expect(canManage(sharer, them)).toBe(true);
  expect(canManage(sharer, { ...them, access: "GROUP" })).toBe(true);
  expect(canManage({ ...sharer, role: "SITE_EDIT" }, them)).toBe(false);
  expect(canManage(sharer, { ...them, role: "QUETTAADMIN" })).toBe(false);
  expect(canManage(sharer, { ...them, passwordHash: "x" })).toBe(false);
  expect(canManage({ ...sharer, role: "EDIT" }, them)).toBe(false);
  expect(canManage(boss, { ...them, role: "QUETTAADMIN" })).toBe(true);
  expect(canManage({ ...boss, userId: "b" }, them)).toBe(false); // never yourself
  expect(canRemove(boss, them)).toBe(true);
  expect(canRemove(boss, { ...them, access: "GROUP" })).toBe(false);
});

it("doesn't let anyone give out more than they have", async () => {
  expect(await inviteAs(["bo@school.org"], "QUETTAADMIN", sharer)).toHaveProperty("error");
  expect(await inviteAs(["bo@school.org"], "VIEW_DRAFTS", { userId: "e", role: "EDIT" })).toHaveProperty("error");
  await inviteAs(["bo@school.org"], "VIEW_DRAFTS", sharer);
  expect(get("bo@school.org")).toMatchObject({ role: "VIEW_DRAFTS", invitedById: "s" });
  expect(await setRole("bo@school.org", "QUETTAADMIN", sharer)).toBe(false);
  expect(await setRole("bo@school.org", "EDIT", sharer)).toBe(true);
  await admit(google("bo@school.org"));
  expect(get("bo@school.org").role).toBe("EDIT"); // signing in doesn't change it
  expect(await setRole("bo@school.org", "QUETTAADMIN", boss)).toBe(true);
  expect(await setRole("bo@school.org", "VIEW_DRAFTS", sharer)).toBe(false); // out of their reach now
});

it("gives people in the group a role, before or after they first sign in", async () => {
  state.members = ["ana@school.org", "cy@school.org"];
  await admit(google("ana@school.org"));
  expect(get("ana@school.org").role).toBe("EDIT_SHARE");
  expect(await setRole("cy@school.org", "VIEW_DRAFTS", { userId: "e", role: "SITE_EDIT" })).toBe(false);
  expect(await setRole("cy@school.org", "QUETTAADMIN", sharer)).toBe(false);
  expect(await setRole("cy@school.org", "VIEW_DRAFTS", sharer)).toBe(true);
  await admit(google("cy@school.org"));
  expect(get("cy@school.org").role).toBe("VIEW_DRAFTS");
  expect(await setRole("stranger@school.org", "EDIT", boss)).toBe(false);
});

it("doesn't pass a role on when the school gives the address to someone else", async () => {
  state.members = ["ana@school.org"];
  await admit(google("ana@school.org", "first"));
  await setRole("ana@school.org", "QUETTAADMIN", boss);
  await admit(google("ana@school.org", "second"));
  expect(get("ana@school.org").role).toBe("EDIT_SHARE");
});

it("protects the password login's account from being taken over by an invitation", async () => {
  state.users = [{ id: "u1", email: "admin@school.org", passwordHash: "x", access: null, googleSub: null, role: "QUETTAADMIN" }];
  expect(await inviteAs(["admin@school.org"], "VIEW_DRAFTS", sharer)).toEqual({ added: [], already: ["admin@school.org"] });
  expect(get("admin@school.org")).toMatchObject({ role: "QUETTAADMIN", access: null });
  await inviteAs(["admin@school.org"], "VIEW_DRAFTS", { ...boss, userId: "u2" });
  expect(get("admin@school.org")).toMatchObject({ role: "QUETTAADMIN", access: "INVITE" });
  await admit(google("admin@school.org", "first"));
  expect(await admit(google("admin@school.org", "second"))).toEqual({ problem: "address-taken" });
});

it("reads addresses however they're pasted", () => {
  expect(readAddresses("Ana Lee <Ana@school.org>, bo@school.org;bo@school.org\ncy@school.org")).toEqual(["ana@school.org", "bo@school.org", "cy@school.org"]);
});
