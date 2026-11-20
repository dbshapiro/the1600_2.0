/**
 * Encryption for secrets stored in the database (AI provider API keys).
 *
 * AES-256-GCM: an authenticated cipher, so a tampered value (or one encrypted
 * with a different secret) fails to decrypt instead of returning garbage.
 *
 * The 256-bit key is derived with HKDF-SHA256 from SETTINGS_ENCRYPTION_KEY,
 * or SESSION_SECRET when that isn't set. Changing that secret makes every
 * stored key unreadable: decryptSecret() then returns null and the admin UI
 * asks for the key to be re-entered (nothing crashes).
 *
 * Stored format: "v1:" + base64url(iv[12] | authTag[16] | ciphertext).
 * `context` (e.g. "ai:gemini") is bound in as additional authenticated data,
 * so a ciphertext copied into another provider's slot won't decrypt either.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";
const SALT = "the1600/settings-encryption/v1";
const INFO = "stored-api-keys";

export function encryptionSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.SETTINGS_ENCRYPTION_KEY?.trim() || env.SESSION_SECRET?.trim();
  if (!s || s.length < 32) {
    throw new Error("Set SETTINGS_ENCRYPTION_KEY (or SESSION_SECRET) to a random string of at least 32 characters to store API keys.");
  }
  return s;
}

function deriveKey(secret: string) {
  return Buffer.from(hkdfSync("sha256", secret, SALT, INFO, 32));
}

export function encryptSecret(plain: string, context: string, secret = encryptionSecret()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  cipher.setAAD(Buffer.from(context));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64url")}`;
}

/** Returns null when the value can't be decrypted (wrong secret, tampered, malformed). */
export function decryptSecret(stored: string, context: string, secret?: string): string | null {
  try {
    const [version, payload] = stored.split(":");
    if (version !== VERSION || !payload) return null;
    const buf = Buffer.from(payload, "base64url");
    if (buf.length < 12 + 16 + 1) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret ?? encryptionSecret()), buf.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
