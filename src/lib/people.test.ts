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
import { admit, canRemove, invite, mayEnter, readAddresses, removeInvite } from "./people";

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
  await invite(["ana@school.org"], "u0");
  state.members = ["ana@school.org"];
  expect(await admit(google("ana@school.org"))).toHaveProperty("userId");
  expect(await mayEnter(get("ana@school.org"), "google")).toBe(true);
  state.members = [];
  expect(await mayEnter(get("ana@school.org"), "google")).toBe(false);
  expect(await admit(google("ana@school.org"))).toEqual({ problem: "not-invited" });
});

it("lets invited people in until they're removed", async () => {
  expect(await invite(["bo@school.org", "ana@school.org"], "u0")).toEqual({ added: ["bo@school.org", "ana@school.org"], already: [] });
  expect(await invite(["bo@school.org"], "u0")).toEqual({ added: [], already: ["bo@school.org"] });
  await admit(google("bo@school.org"));
  const bo = get("bo@school.org");
  expect(await mayEnter(bo, "google")).toBe(true);
  expect(await mayEnter(bo, "password")).toBe(false);
  expect(await removeInvite(bo.id, { userId: "someone", manager: false })).toBe(false);
  expect(await removeInvite(bo.id, { userId: "u0", manager: false })).toBe(true);
  expect(get("bo@school.org")).toBeUndefined();
});

it("doesn't pass an invitation on when the school gives the address to someone else", async () => {
  await invite(["bo@school.org"], "u0");
  await admit(google("bo@school.org", "first"));
  expect(await admit(google("bo@school.org", "second"))).toEqual({ problem: "not-invited" });
});

it("follows someone whose address changes", async () => {
  await invite(["bo@school.org"], "u0");
  await admit(google("bo@school.org", "1"));
  await admit(google("bo.new@school.org", "1"));
  expect(state.users.map((u) => u.email)).toEqual(["bo.new@school.org"]);
});

it("invites only school addresses", async () => {
  for (const bad of ["a@gmail.com", "a@evil-school.org", "a@school.org.evil.com", "a@b@school.org"]) expect(await invite([bad], "u0")).toHaveProperty("error");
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

it("decides who can remove whom", () => {
  const them = { id: "b", access: "INVITE" as const, invitedById: "a" };
  expect(canRemove({ userId: "a", manager: false }, them)).toBe(true);
  expect(canRemove({ userId: "c", manager: false }, them)).toBe(false);
  expect(canRemove({ userId: "c", manager: true }, them)).toBe(true);
  expect(canRemove({ userId: "b", manager: true }, them)).toBe(false);
  expect(canRemove({ userId: "c", manager: true }, { ...them, access: "GROUP" })).toBe(false);
});

it("reads addresses however they're pasted", () => {
  expect(readAddresses("Ana Lee <Ana@school.org>, bo@school.org;bo@school.org\ncy@school.org")).toEqual(["ana@school.org", "bo@school.org", "cy@school.org"]);
});
