import { describe, expect, it } from "vitest";
import { assertSameOrigin, bearerToken, handle, HttpError, json } from "../netlify/lib/http";
import { aalFromJwt } from "../netlify/lib/auth";

const site = "https://createfolow.netlify.app";
const req = (method: string, headers: Record<string, string> = {}) => new Request(`${site}/api/x`, { method, headers });

describe("same-origin guard", () => {
  it("allows GET without Origin", () => expect(() => assertSameOrigin(req("GET"), site)).not.toThrow());
  it("rejects POST without Origin (curl)", () => expect(() => assertSameOrigin(req("POST"), site)).toThrow(HttpError));
  it("rejects foreign Origin", () =>
    expect(() => assertSameOrigin(req("POST", { origin: "https://evil.example" }), site)).toThrow(HttpError));
  it("accepts own Origin", () => expect(() => assertSameOrigin(req("POST", { origin: site }), site)).not.toThrow());
});

describe("bearer token", () => {
  it("extracts the token", () => expect(bearerToken(req("GET", { authorization: "Bearer abc.def.ghi" }))).toBe("abc.def.ghi"));
  it("rejects a missing header with 401", () => {
    try {
      bearerToken(req("GET"));
      expect.unreachable();
    } catch (e) {
      expect((e as HttpError).status).toBe(401);
    }
  });
});

describe("aal claim", () => {
  const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
  it("reads aal2", () => expect(aalFromJwt(jwt({ aal: "aal2" }))).toBe("aal2"));
  it("defaults to aal1", () => {
    expect(aalFromJwt(jwt({}))).toBe("aal1");
    expect(aalFromJwt("garbage")).toBe("aal1");
  });
});

describe("handle()", () => {
  it("maps HttpError to JSON and hides other errors", async () => {
    const r1 = await handle(async () => {
      throw new HttpError(403, "nope");
    })(req("GET"));
    expect(r1.status).toBe(403);
    expect(await r1.json()).toEqual({ error: "nope" });
    const r2 = await handle(async () => {
      throw new Error("db password leaked?");
    })(req("GET"));
    expect(r2.status).toBe(500);
    expect(JSON.stringify(await r2.json())).not.toContain("password");
  });
  it("json() sets no-store", () => expect(json(200, {}).headers.get("cache-control")).toBe("no-store"));
});
