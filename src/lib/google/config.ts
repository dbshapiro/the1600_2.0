import "server-only";

/**
 * Google sign-in settings. They come from the server's settings (.env) and not
 * from the admin, so that only IT can change who is let in.
 * Setup guide: docs/GOOGLE-SIGN-IN.md.
 */
export type GoogleConfig = {
  clientId: string;
  clientSecret: string;
  /** School email domains, e.g. ["school.org"]. Nobody outside them gets in. */
  domains: string[];
  /** This site's own address, without a slash at the end. */
  siteUrl: string;
  /** The Google Group whose members may sign in; "" if only invitations are used. */
  group: string;
  /** The service account that reads the group: a file path, or the JSON itself. */
  serviceAccount: string;
};

type Env = Record<string, string | undefined>;
const SETTINGS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_DOMAIN", "SITE_URL"] as const;

/** Null when Google sign-in is off. `missing` lists what's left to fill in when it's half set up. */
export function readGoogleConfig(env: Env): { config: GoogleConfig | null; missing: string[] } {
  const get = (name: string) => env[name]?.trim() ?? "";
  const missing: string[] = SETTINGS.filter((name) => !get(name));
  // A group without the account that reads it (or the reverse) can't work.
  if (get("GOOGLE_GROUP") && !get("GOOGLE_SERVICE_ACCOUNT")) missing.push("GOOGLE_SERVICE_ACCOUNT");
  if (!get("GOOGLE_GROUP") && get("GOOGLE_SERVICE_ACCOUNT")) missing.push("GOOGLE_GROUP");
  const domains = get("GOOGLE_DOMAIN").toLowerCase().split(",").map((d) => d.trim().replace(/^@/, "")).filter(Boolean);
  if (get("GOOGLE_DOMAIN") && !domains.length) missing.push("GOOGLE_DOMAIN");
  if (missing.length) {
    const started = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_DOMAIN", "GOOGLE_GROUP", "GOOGLE_SERVICE_ACCOUNT"].some(get);
    return { config: null, missing: started ? missing : [] };
  }
  return {
    missing: [],
    config: {
      clientId: get("GOOGLE_CLIENT_ID"),
      clientSecret: get("GOOGLE_CLIENT_SECRET"),
      domains,
      siteUrl: get("SITE_URL").replace(/\/+$/, ""),
      group: get("GOOGLE_GROUP").toLowerCase(),
      serviceAccount: get("GOOGLE_SERVICE_ACCOUNT"),
    },
  };
}

export const googleConfig = () => readGoogleConfig(process.env).config;

/** The backup password login. IT can turn it off with PASSWORD_LOGIN=off, but only once Google works as a way in. */
export const passwordLoginOn = (env: Env = process.env) => env.PASSWORD_LOGIN?.trim().toLowerCase() !== "off" || !readGoogleConfig(env).config;

/** Is this address in one of the school's domains? */
export const inDomain = (email: string, domains: string[]) => domains.includes(email.toLowerCase().split("@").at(-1) ?? "");
