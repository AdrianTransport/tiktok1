import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decrypt, encrypt, keyRingFromEnv, needsRotation } from "../netlify/lib/crypto";

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");

describe("token encryption", () => {
  it("round-trips a token", () => {
    const ring = keyRingFromEnv({ TOKEN_ENC_KEY: k1, TOKEN_ENC_KEY_VERSION: "1" });
    const sealed = encrypt("act.secret-token", ring);
    expect(sealed).not.toContain("secret");
    expect(decrypt(sealed, ring)).toBe("act.secret-token");
  });

  it("uses a fresh IV every time", () => {
    const ring = keyRingFromEnv({ TOKEN_ENC_KEY: k1 });
    expect(encrypt("same", ring)).not.toBe(encrypt("same", ring));
  });

  it("rejects tampered ciphertext", () => {
    const ring = keyRingFromEnv({ TOKEN_ENC_KEY: k1 });
    const buf = Buffer.from(encrypt("value", ring), "base64url");
    buf[buf.length - 1] = buf[buf.length - 1]! ^ 0xff;
    expect(() => decrypt(buf.toString("base64url"), ring)).toThrow();
  });

  it("decrypts old-key values during rotation and flags them", () => {
    const old = keyRingFromEnv({ TOKEN_ENC_KEY: k1, TOKEN_ENC_KEY_VERSION: "1" });
    const sealed = encrypt("value", old);
    const rotated = keyRingFromEnv({ TOKEN_ENC_KEY: k2, TOKEN_ENC_KEY_VERSION: "2", TOKEN_ENC_KEY_V1: k1 });
    expect(decrypt(sealed, rotated)).toBe("value");
    expect(needsRotation(sealed, rotated)).toBe(true);
    expect(needsRotation(encrypt("value", rotated), rotated)).toBe(false);
  });

  it("refuses missing or short keys", () => {
    expect(() => keyRingFromEnv({})).toThrow();
    expect(() => keyRingFromEnv({ TOKEN_ENC_KEY: Buffer.alloc(16).toString("base64") })).toThrow();
  });
});
