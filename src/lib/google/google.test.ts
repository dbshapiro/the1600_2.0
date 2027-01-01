import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { inDomain, passwordLoginOn, readGoogleConfig } from "./config";
import { FRESH_FOR, forgetGroup, groupMembers } from "./group";
import { googleSignInUrl, readProfile } from "./sign-in";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = JSON.stringify({ client_email: "site@x.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
const ENV = {
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_DOMAIN: "School.org, students.school.org",
  SITE_URL: "https://paper.school.org/",
  GOOGLE_GROUP: "Editors@school.org",
  GOOGLE_SERVICE_ACCOUNT: key,
};
const config = readGoogleConfig(ENV).config!;

it("reads the settings, and says what's missing when half set up", () => {
  expect(config).toMatchObject({ domains: ["school.org", "students.school.org"], siteUrl: "https://paper.school.org", group: "editors@school.org" });
  expect(readGoogleConfig({ SITE_URL: "x" })).toEqual({ config: null, missing: [] });
  expect(readGoogleConfig({ ...ENV, GOOGLE_SERVICE_ACCOUNT: "" })).toEqual({ config: null, missing: ["GOOGLE_SERVICE_ACCOUNT"] });
  expect(readGoogleConfig({ ...ENV, GOOGLE_DOMAIN: " , " }).config).toBeNull();
});

it("turns the password login off only when Google is set up", () => {
  expect(passwordLoginOn({})).toBe(true);
  expect(passwordLoginOn({ PASSWORD_LOGIN: "off" })).toBe(true);
  expect(passwordLoginOn({ ...ENV, PASSWORD_LOGIN: "off" })).toBe(false);
});

it("compares whole domains", () => {
  expect(inDomain("a@school.org", config.domains)).toBe(true);
  for (const email of ["a@notschool.org", "a@school.org.evil.com", "a@x.school.org", "school.org@gmail.com", ""]) expect(inDomain(email, config.domains)).toBe(false);
});

it("accepts only verified school accounts that answer this sign-in", () => {
  const token = { sub: "1", nonce: "n", hd: "school.org", email: "Ana@school.org", email_verified: true, name: "Ana" };
  expect(readProfile(token, config, "n")).toEqual({ sub: "1", email: "ana@school.org", name: "Ana" });
  for (const wrong of [{ hd: undefined }, { hd: "other.org" }, { nonce: "old" }, { nonce: undefined }, { email_verified: false }, { sub: undefined }])
    expect(readProfile({ ...token, ...wrong }, config, "n")).toBeNull();
  expect(readProfile({ ...token, nonce: "" }, config, "")).toBeNull();
});

it("sends people to Google with our address, state and nonce", () => {
  const q = new URL(googleSignInUrl(config, "s", "n")).searchParams;
  expect(q.get("redirect_uri")).toBe("https://paper.school.org/api/auth/google/callback");
  expect([q.get("state"), q.get("nonce"), q.get("hd")]).toEqual(["s", "n", null]);
});

// ---- the group ----
let lists: Record<string, unknown[]>;
let down: boolean;
const fetched: string[] = [];
const person = (id: string) => ({ type: "USER", preferredMemberKey: { id } });
const inner = (id: string) => ({ type: "GROUP", preferredMemberKey: { id } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  forgetGroup();
  fetched.length = 0;
  down = false;
  lists = { "editors@school.org": [person("Ana@school.org"), inner("staff@school.org")], "staff@school.org": [person("bo@school.org"), inner("editors@school.org")] };
  vi.stubGlobal("fetch", async (address: string) => {
    const url = new URL(address);
    fetched.push(url.pathname);
    if (down) return Response.json({ error: { message: "No permission" } }, { status: 403 });
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "t" });
    if (url.pathname.endsWith("groups:lookup")) return Response.json({ name: `groups/${url.searchParams.get("groupKey.id")}` });
    // One member per page, to check that every page is read.
    const all = lists[url.pathname.split("/")[3]];
    const at = Number(url.searchParams.get("pageToken") ?? 0);
    return Response.json({ memberships: all.slice(at, at + 1), ...(at + 1 < all.length && { nextPageToken: String(at + 1) }) });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reads every page, and groups inside the group, without going in circles", async () => {
  expect(await groupMembers()).toEqual({ members: ["ana@school.org", "bo@school.org"], error: null });
});

it("asks Google once for requests that arrive together, then again when the list is old", async () => {
  await Promise.all([groupMembers(), groupMembers()]);
  const once = fetched.length;
  await groupMembers();
  expect(fetched.length).toBe(once);
  lists["editors@school.org"] = [person("ana@school.org")];
  vi.setSystemTime(Date.now() + FRESH_FOR + 1);
  expect((await groupMembers()).members).toEqual(["ana@school.org"]);
});

it("trusts the last list for a day when Google is down, and lets nobody in without one", async () => {
  await groupMembers();
  down = true;
  vi.setSystemTime(Date.now() + 23 * 3_600_000);
  expect(await groupMembers()).toEqual({ members: ["ana@school.org", "bo@school.org"], error: "No permission" });
  vi.setSystemTime(Date.now() + 2 * 3_600_000);
  expect((await groupMembers()).members).toEqual([]);
  forgetGroup();
  expect(await groupMembers()).toEqual({ members: [], error: "No permission" });
});
