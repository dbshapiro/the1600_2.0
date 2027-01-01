import "server-only";
import { readFile } from "node:fs/promises";
import { importPKCS8, SignJWT } from "jose";
import { googleConfig, type GoogleConfig } from "./config";

/**
 * Who is in the school's Google Group. The site reads the list as its own
 * "service account" (a login for a program), which IT gives the Groups Reader
 * role. It can't change the group.
 * https://docs.cloud.google.com/identity/docs/how-to/setup
 */
const API = "https://cloudidentity.googleapis.com/v1";
const SCOPE = "https://www.googleapis.com/auth/cloud-identity.groups.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const MINUTE = 60_000;
/** How soon someone IT removes loses access. */
export const FRESH_FOR = 5 * MINUTE;
/** If Google can't be reached, trust the last list this long, so an outage doesn't lock everyone out. */
const TRUST_FOR = 24 * 60 * MINUTE;

async function askGoogle<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(8_000) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? body?.error_description ?? `Google answered ${res.status}`);
  return body as T;
}

async function accessToken(serviceAccount: string) {
  const text = serviceAccount.startsWith("{") ? serviceAccount : await readFile(serviceAccount, "utf8");
  const key = JSON.parse(text) as { client_email: string; private_key: string };
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(key.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(await importPKCS8(key.private_key, "RS256"));
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  return (await askGoogle<{ access_token: string }>(TOKEN_URL, { method: "POST", body })).access_token;
}

type Page = { memberships?: { type?: string; preferredMemberKey?: { id?: string } }[]; nextPageToken?: string };

/** Everyone in the group, including people in groups inside it. */
export async function fetchMembers(c: Pick<GoogleConfig, "group" | "serviceAccount">): Promise<string[]> {
  const headers = { authorization: `Bearer ${await accessToken(c.serviceAccount)}` };
  const people = new Set<string>();
  const groups = [c.group]; // grows as groups are found inside groups
  for (let i = 0; i < groups.length; i++) {
    const { name } = await askGoogle<{ name: string }>(`${API}/groups:lookup?${new URLSearchParams({ "groupKey.id": groups[i] })}`, { headers });
    let pageToken = "";
    do {
      const query = new URLSearchParams({ view: "FULL", pageSize: "500", ...(pageToken && { pageToken }) });
      const page = await askGoogle<Page>(`${API}/${name}/memberships?${query}`, { headers });
      for (const m of page.memberships ?? []) {
        const email = m.preferredMemberKey?.id?.toLowerCase();
        if (!email) continue;
        if (m.type !== "GROUP") people.add(email);
        else if (!groups.includes(email)) groups.push(email);
      }
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);
  }
  return [...people].sort();
}

type GroupList = { members: string[]; error: string | null };
let last: { group: string; members: string[]; at: number } | null = null;
let failed: { error: string; at: number } | null = null;
let asking: Promise<GroupList> | null = null;

async function refresh(c: GoogleConfig): Promise<GroupList> {
  try {
    last = { group: c.group, members: await fetchMembers(c), at: Date.now() };
    failed = null;
  } catch (e) {
    failed = { error: (e as Error).message, at: Date.now() };
    console.error("Could not read the Google Group:", failed.error);
  }
  return current(c);
}

function current(c: GoogleConfig): GroupList {
  const usable = last && last.group === c.group && Date.now() - last.at < TRUST_FOR;
  return { members: usable ? last!.members : [], error: failed?.error ?? null };
}

/** The group's members, asking Google at most every few minutes. Never throws: see `error`. */
export async function groupMembers(): Promise<GroupList> {
  const c = googleConfig();
  if (!c?.group) return { members: [], error: null };
  const fresh = last?.group === c.group && Date.now() - last.at < FRESH_FOR;
  const justFailed = failed && Date.now() - failed.at < MINUTE; // don't make every click wait for a broken connection
  if (fresh || justFailed) return current(c);
  // Share one question between requests that arrive together.
  asking ??= refresh(c).finally(() => (asking = null));
  return asking;
}

/** Forget what was read, for tests. */
export function forgetGroup() {
  last = failed = asking = null;
}
