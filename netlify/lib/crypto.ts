import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM envelope for secrets at rest (TikTok tokens, ad tokens).
 * Format (base64url): version(1 byte) | iv(12) | tag(16) | ciphertext
 * The version byte lets us rotate TOKEN_ENC_KEY without a flag day.
 */

export interface KeyRing {
  current: number;
  keys: Map<number, Buffer>;
}

export function keyRingFromEnv(env: NodeJS.ProcessEnv = process.env): KeyRing {
  const current = Number(env.TOKEN_ENC_KEY_VERSION ?? "1");
  const keys = new Map<number, Buffer>();
  const primary = env.TOKEN_ENC_KEY;
  if (primary) keys.set(current, decodeKey(primary));
  // Previous key kept during rotation: TOKEN_ENC_KEY_V<n>
  for (const [name, value] of Object.entries(env)) {
    const m = /^TOKEN_ENC_KEY_V(\d+)$/.exec(name);
    if (m && value) keys.set(Number(m[1]), decodeKey(value));
  }
  if (!Number.isInteger(current) || current < 1 || current > 255) throw new Error("TOKEN_ENC_KEY_VERSION must be 1-255");
  if (!keys.has(current)) throw new Error("TOKEN_ENC_KEY is not configured");
  return { current, keys };
}

function decodeKey(b64: string): Buffer {
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes (base64)");
  return key;
}

export function encrypt(plaintext: string, ring: KeyRing): string {
  const key = ring.keys.get(ring.current)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([ring.current]), iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function decrypt(sealed: string, ring: KeyRing): string {
  const buf = Buffer.from(sealed, "base64url");
  if (buf.length < 1 + 12 + 16 + 1) throw new Error("Ciphertext too short");
  const version = buf[0]!;
  const key = ring.keys.get(version);
  if (!key) throw new Error(`No key for version ${version}`);
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(1, 13));
  decipher.setAuthTag(buf.subarray(13, 29));
  return Buffer.concat([decipher.update(buf.subarray(29)), decipher.final()]).toString("utf8");
}

/** True when a sealed value was written with an older key and should be re-encrypted. */
export function needsRotation(sealed: string, ring: KeyRing): boolean {
  return Buffer.from(sealed, "base64url")[0] !== ring.current;
}
