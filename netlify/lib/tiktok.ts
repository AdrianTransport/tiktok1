import { z } from "zod";

/**
 * Thin, typed client for the official TikTok v2 Open API (Login Kit, Display API).
 * Docs: developers.tiktok.com — token lifetimes are read from responses, never hard-coded,
 * because TikTok changed them (and started rotating refresh tokens) in November 2026.
 */

export const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const API = "https://open.tiktokapis.com/v2";

export const DEFAULT_SCOPES = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"] as const;

export interface TikTokConfig {
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
}

export class TikTokError extends Error {
  constructor(
    public code: string,
    message: string,
    public status?: number,
    public logId?: string,
  ) {
    super(message);
  }
  /** Errors that mean the user must authorize again (no retry will help). */
  get requiresReauth(): boolean {
    return ["invalid_grant", "access_token_invalid", "scope_not_authorized"].includes(this.code) || this.status === 401;
  }
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): TikTokConfig | null {
  const clientKey = env.TIKTOK_CLIENT_KEY;
  const clientSecret = env.TIKTOK_CLIENT_SECRET;
  const redirectUri = env.TIKTOK_REDIRECT_URI;
  if (!clientKey || !clientSecret || !redirectUri) return null;
  const scopes = (env.TIKTOK_SCOPES ?? DEFAULT_SCOPES.join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { clientKey, clientSecret, redirectUri, scopes };
}

export function buildAuthorizeUrl(cfg: TikTokConfig, state: string): string {
  const params = new URLSearchParams({
    client_key: cfg.clientKey,
    response_type: "code",
    scope: cfg.scopes.join(","),
    redirect_uri: cfg.redirectUri,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

const TokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.coerce.number().positive(),
  refresh_token: z.string().min(1),
  refresh_expires_in: z.coerce.number().positive(),
  open_id: z.string().min(1),
  scope: z.string().default(""),
});

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  openId: string;
  scopes: string[];
}

export function parseScopes(scope: string): string[] {
  return [...new Set(scope.split(/[,\s]+/).filter(Boolean))].sort();
}

export function toTokenSet(raw: unknown, now = Date.now()): TokenSet {
  const obj = raw as Record<string, unknown> | null;
  if (obj && typeof obj.error === "string" && obj.error) {
    throw new TikTokError(obj.error, String(obj.error_description ?? obj.error), undefined, String(obj.log_id ?? ""));
  }
  const parsed = TokenResponse.safeParse(raw);
  if (!parsed.success) throw new TikTokError("invalid_response", "TikTok token response is incomplete");
  const t = parsed.data;
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    accessExpiresAt: new Date(now + t.expires_in * 1000),
    refreshExpiresAt: new Date(now + t.refresh_expires_in * 1000),
    openId: t.open_id,
    scopes: parseScopes(t.scope),
  };
}

type Fetch = typeof fetch;

async function postForm(url: string, form: Record<string, string>, f: Fetch): Promise<unknown> {
  const res = await f(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !(body as { error?: string }).error) throw new TikTokError("http_error", `TikTok HTTP ${res.status}`, res.status);
  return body;
}

export async function exchangeCode(cfg: TikTokConfig, code: string, f: Fetch = fetch, now = Date.now()): Promise<TokenSet> {
  const body = await postForm(
    `${API}/oauth/token/`,
    { client_key: cfg.clientKey, client_secret: cfg.clientSecret, code, grant_type: "authorization_code", redirect_uri: cfg.redirectUri },
    f,
  );
  return toTokenSet(body, now);
}

/** Refresh. TikTok rotates the refresh token: the caller MUST persist the returned pair atomically. */
export async function refreshTokens(cfg: TikTokConfig, refreshToken: string, f: Fetch = fetch, now = Date.now()): Promise<TokenSet> {
  const body = await postForm(
    `${API}/oauth/token/`,
    { client_key: cfg.clientKey, client_secret: cfg.clientSecret, grant_type: "refresh_token", refresh_token: refreshToken },
    f,
  );
  return toTokenSet(body, now);
}

export async function revokeToken(cfg: TikTokConfig, accessToken: string, f: Fetch = fetch): Promise<void> {
  const body = (await postForm(`${API}/oauth/revoke/`, { client_key: cfg.clientKey, client_secret: cfg.clientSecret, token: accessToken }, f)) as {
    error?: string;
    error_description?: string;
  };
  if (body.error) throw new TikTokError(body.error, body.error_description ?? body.error);
}

/** Which user/info fields each scope unlocks. Asking for a field without its scope fails the whole call. */
export const FIELDS_BY_SCOPE: Record<string, string[]> = {
  "user.info.basic": ["open_id", "avatar_url", "display_name"],
  "user.info.profile": ["username", "bio_description", "profile_deep_link", "is_verified"],
  "user.info.stats": ["follower_count", "following_count", "likes_count", "video_count"],
};

export function userFieldsFor(scopes: string[]): string[] {
  return scopes.flatMap((s) => FIELDS_BY_SCOPE[s] ?? []);
}

export interface TikTokUser {
  open_id?: string;
  avatar_url?: string;
  display_name?: string;
  username?: string;
  bio_description?: string;
  profile_deep_link?: string;
  is_verified?: boolean;
  follower_count?: number;
  following_count?: number;
  likes_count?: number;
  video_count?: number;
}

async function getJson(url: string, accessToken: string, f: Fetch, init: RequestInit = {}): Promise<{ data?: unknown }> {
  const res = await f(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(15000),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: unknown; error?: { code?: string; message?: string; log_id?: string } };
  const code = body.error?.code;
  if (!res.ok || (code && code !== "ok")) {
    throw new TikTokError(code ?? "http_error", body.error?.message ?? `TikTok HTTP ${res.status}`, res.status, body.error?.log_id);
  }
  return body;
}

export async function getUserInfo(accessToken: string, scopes: string[], f: Fetch = fetch): Promise<TikTokUser> {
  const fields = userFieldsFor(scopes);
  if (fields.length === 0) return {};
  const body = await getJson(`${API}/user/info/?fields=${fields.join(",")}`, accessToken, f);
  return ((body.data as { user?: TikTokUser } | undefined)?.user ?? {}) as TikTokUser;
}

export interface TikTokVideo {
  id: string;
  title?: string;
  cover_image_url?: string;
  share_url?: string;
  duration?: number;
  create_time?: number;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
}

const VIDEO_FIELDS = "id,title,cover_image_url,share_url,duration,create_time,view_count,like_count,comment_count,share_count";

/** Most recent public videos, newest first. Stops after `maxPages` pages (20 videos each). */
export async function listVideos(accessToken: string, f: Fetch = fetch, maxPages = 3): Promise<TikTokVideo[]> {
  const out: TikTokVideo[] = [];
  let cursor: number | undefined;
  for (let page = 0; page < maxPages; page++) {
    const body = await getJson(`${API}/video/list/?fields=${VIDEO_FIELDS}`, accessToken, f, {
      method: "POST",
      body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }),
    });
    const data = (body.data ?? {}) as { videos?: TikTokVideo[]; cursor?: number; has_more?: boolean };
    out.push(...(data.videos ?? []));
    if (!data.has_more || !data.cursor) break;
    cursor = data.cursor;
  }
  return out;
}
