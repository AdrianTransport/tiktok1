import { beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { keyRingFromEnv, decrypt } from "../netlify/lib/crypto";
import {
  AccountError,
  completeConnection,
  disconnectAccount,
  getAccessToken,
  refreshAccount,
  removeAccount,
  syncAccount,
  type AccountRow,
  type Deps,
  type OAuthStateRow,
  type Store,
  type TokenRow,
} from "../netlify/lib/accounts";
import { buildAuthorizeUrl, parseScopes, toTokenSet, TikTokError, userFieldsFor, type TikTokConfig } from "../netlify/lib/tiktok";

const ring = keyRingFromEnv({ TOKEN_ENC_KEY: randomBytes(32).toString("base64") });
const cfg: TikTokConfig = {
  clientKey: "ck",
  clientSecret: "cs",
  redirectUri: "https://createfolow.netlify.app/api/tiktok/callback",
  scopes: ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"],
};
const NOW = new Date("2026-12-13T12:00:00Z");

// ---------------------------------------------------------------- in-memory store
function memoryStore() {
  const states = new Map<string, OAuthStateRow>();
  const accounts = new Map<string, AccountRow & Record<string, unknown>>();
  const tokens = new Map<string, TokenRow>();
  const logs: string[] = [];
  const stats: unknown[] = [];
  const videos = new Map<string, number>();
  let seq = 0;
  const store: Store = {
    async consumeState(s) {
      const row = states.get(s) ?? null;
      states.delete(s);
      return row;
    },
    async getAccount(id) {
      return accounts.get(id) ?? null;
    },
    async upsertAccount(row) {
      const existing = [...accounts.values()].find((a) => a.project_id === row.project_id && a.open_id === row.open_id);
      const id = existing?.id ?? `acc-${++seq}`;
      const next = { ...(existing ?? { status: "active" as const }), ...row, id } as AccountRow & Record<string, unknown>;
      accounts.set(id, next);
      return next;
    },
    async updateAccount(id, patch) {
      const a = accounts.get(id);
      if (a) accounts.set(id, { ...a, ...patch } as AccountRow & Record<string, unknown>);
    },
    async deleteAccount(id) {
      accounts.delete(id);
      tokens.delete(id);
    },
    async getTokens(id) {
      return tokens.get(id) ?? null;
    },
    async saveTokens(row) {
      tokens.set(row.account_id, { ...row, refresh_lock_until: null });
    },
    async lockForRefresh(id, until, now) {
      const t = tokens.get(id);
      if (!t) return null;
      if (t.refresh_lock_until && new Date(t.refresh_lock_until) > now) return null;
      t.refresh_lock_until = until.toISOString();
      return { ...t };
    },
    async releaseLock(id) {
      const t = tokens.get(id);
      if (t) t.refresh_lock_until = null;
    },
    async deleteTokens(id) {
      tokens.delete(id);
    },
    async upsertDailyStats(row) {
      stats.push(row);
    },
    async upsertVideos(id, v) {
      videos.set(id, v.length);
    },
    async log(e) {
      logs.push(e.action);
    },
  };
  return { store, states, accounts, tokens, logs, stats, videos };
}

// ---------------------------------------------------------------- fake TikTok
interface Call {
  url: string;
  body: string;
}
function fakeTikTok(opts: { openId?: string; refreshError?: string; revokeFails?: boolean } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? String(init.body) : "";
    calls.push({ url, body });
    const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
    if (url.endsWith("/oauth/token/")) {
      const form = new URLSearchParams(body);
      if (form.get("grant_type") === "refresh_token" && opts.refreshError) {
        return new Response(JSON.stringify({ error: opts.refreshError, error_description: "x" }), { status: 400 });
      }
      n++;
      return ok({
        access_token: `act-${n}`,
        refresh_token: `rft-${n}`,
        expires_in: 7200,
        refresh_expires_in: 15552000,
        open_id: opts.openId ?? "open-1",
        scope: "user.info.basic,user.info.stats,video.list",
        token_type: "Bearer",
      });
    }
    if (url.endsWith("/oauth/revoke/")) return opts.revokeFails ? new Response("{}", { status: 500 }) : ok({});
    if (url.includes("/user/info/")) return ok({ data: { user: { display_name: "cristianweb.ro", follower_count: 11780, likes_count: 5 } }, error: { code: "ok" } });
    if (url.includes("/video/list/")) return ok({ data: { videos: [{ id: "1" }, { id: "2" }], has_more: false }, error: { code: "ok" } });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { f, calls, tokenCalls: () => calls.filter((c) => c.url.endsWith("/oauth/token/")) };
}

let mem: ReturnType<typeof memoryStore>;
beforeEach(() => {
  mem = memoryStore();
  mem.states.set("s".repeat(43), {
    state: "s".repeat(43),
    user_id: "user-a",
    project_id: "proj-1",
    reconnect_account_id: null,
    expires_at: new Date(NOW.getTime() + 600_000).toISOString(),
  });
});
const deps = (f: typeof fetch, now = NOW): Deps => ({ store: mem.store, ring, tiktok: cfg, fetch: f, now: () => now });

describe("TikTok client helpers", () => {
  it("builds the official authorize URL with state and scopes", () => {
    const url = new URL(buildAuthorizeUrl(cfg, "abc"));
    expect(url.origin + url.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(url.searchParams.get("state")).toBe("abc");
    expect(url.searchParams.get("scope")).toBe(cfg.scopes.join(","));
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("asks only for fields covered by granted scopes", () => {
    expect(userFieldsFor(["user.info.basic"])).toEqual(["open_id", "avatar_url", "display_name"]);
    expect(userFieldsFor(["user.info.basic", "user.info.stats"])).toContain("follower_count");
    expect(userFieldsFor(["user.info.basic"])).not.toContain("follower_count");
  });

  it("reads token lifetimes from the response and parses scopes", () => {
    const t = toTokenSet({ access_token: "a", refresh_token: "r", expires_in: 7200, refresh_expires_in: 100, open_id: "o", scope: "video.list,user.info.basic" }, 0);
    expect(t.accessExpiresAt.getTime()).toBe(7_200_000);
    expect(t.scopes).toEqual(["user.info.basic", "video.list"]);
    expect(parseScopes("a, b a")).toEqual(["a", "b"]);
  });

  it("turns TikTok OAuth errors into TikTokError", () => {
    expect(() => toTokenSet({ error: "invalid_grant", error_description: "bad" })).toThrow(TikTokError);
  });
});

describe("connect", () => {
  it("stores the account and encrypted tokens; the state is single-use", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    const tok = mem.tokens.get(acc.id)!;
    expect(tok.access_token_enc).not.toContain("act-1");
    expect(decrypt(tok.access_token_enc, ring)).toBe("act-1");
    expect(decrypt(tok.refresh_token_enc, ring)).toBe("rft-1");
    expect(mem.accounts.get(acc.id)!.follower_count).toBe(11780);
    expect(mem.logs).toContain("tiktok.account.connected");
    await expect(completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" })).rejects.toMatchObject({ code: "state_invalid" });
  });

  it("rejects an expired state without calling TikTok", async () => {
    const tt = fakeTikTok();
    const later = new Date(NOW.getTime() + 3_600_000);
    await expect(completeConnection(deps(tt.f, later), { state: "s".repeat(43), code: "c" })).rejects.toMatchObject({ code: "state_expired" });
    expect(tt.calls).toHaveLength(0);
  });

  it("refuses to reconnect with a different TikTok account and revokes the stray token", async () => {
    const first = await completeConnection(deps(fakeTikTok().f), { state: "s".repeat(43), code: "c" });
    mem.states.set("r".repeat(43), { state: "r".repeat(43), user_id: "user-a", project_id: "proj-1", reconnect_account_id: first.id, expires_at: new Date(NOW.getTime() + 600_000).toISOString() });
    const other = fakeTikTok({ openId: "someone-else" });
    await expect(completeConnection(deps(other.f), { state: "r".repeat(43), code: "c" })).rejects.toBeInstanceOf(AccountError);
    expect(other.calls.some((c) => c.url.endsWith("/oauth/revoke/"))).toBe(true);
  });
});

describe("refresh with rotation", () => {
  it("saves the new pair and never reuses the old refresh token", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    expect(await refreshAccount(deps(tt.f), acc.id)).toBe("refreshed");
    expect(decrypt(mem.tokens.get(acc.id)!.refresh_token_enc, ring)).toBe("rft-2");
    await refreshAccount(deps(tt.f), acc.id);
    const sent = tt.tokenCalls().slice(1).map((c) => new URLSearchParams(c.body).get("refresh_token"));
    expect(sent).toEqual(["rft-1", "rft-2"]);
    expect(mem.tokens.get(acc.id)!.refresh_lock_until).toBeNull();
  });

  it("lets only one concurrent refresh reach TikTok", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    const results = await Promise.allSettled([refreshAccount(deps(tt.f), acc.id), refreshAccount(deps(tt.f), acc.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(tt.tokenCalls()).toHaveLength(2); // 1 connect + 1 refresh
  });

  it("marks the account needs_reauth on invalid_grant and releases the lock", async () => {
    const acc = await completeConnection(deps(fakeTikTok().f), { state: "s".repeat(43), code: "c" });
    expect(await refreshAccount(deps(fakeTikTok({ refreshError: "invalid_grant" }).f), acc.id)).toBe("needs_reauth");
    expect(mem.accounts.get(acc.id)!.status).toBe("needs_reauth");
    expect(mem.tokens.get(acc.id)!.refresh_lock_until).toBeNull();
    expect(mem.logs).toContain("tiktok.account.needs_reauth");
  });

  it("getAccessToken refreshes a token that expires within 5 minutes", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    expect(await getAccessToken(deps(tt.f), acc.id)).toBe("act-1");
    const almostExpired = new Date(NOW.getTime() + 7200_000 - 60_000);
    expect(await getAccessToken(deps(tt.f, almostExpired), acc.id)).toBe("act-2");
  });
});

describe("sync, disconnect, remove", () => {
  it("syncs stats and videos for granted scopes", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    expect(await syncAccount(deps(tt.f), acc.id)).toEqual({ videos: 2 });
    expect(mem.stats).toHaveLength(1);
    expect(tt.calls.find((c) => c.url.includes("/user/info/"))!.url).not.toContain("username"); // profile scope not granted
  });

  it("disconnect deletes tokens even when TikTok revoke fails", async () => {
    const acc = await completeConnection(deps(fakeTikTok().f), { state: "s".repeat(43), code: "c" });
    await disconnectAccount(deps(fakeTikTok({ revokeFails: true }).f), acc.id, "user-a");
    expect(mem.tokens.has(acc.id)).toBe(false);
    expect(mem.accounts.get(acc.id)!.status).toBe("revoked");
    await expect(syncAccount(deps(fakeTikTok().f), acc.id)).rejects.toMatchObject({ code: "needs_reauth" });
  });

  it("remove deletes the account", async () => {
    const tt = fakeTikTok();
    const acc = await completeConnection(deps(tt.f), { state: "s".repeat(43), code: "c" });
    await removeAccount(deps(tt.f), acc.id, "user-a");
    expect(mem.accounts.has(acc.id)).toBe(false);
    expect(mem.logs).toContain("tiktok.account.removed");
  });
});
