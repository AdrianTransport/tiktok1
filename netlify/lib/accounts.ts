import { decrypt, encrypt, type KeyRing } from "./crypto";
import {
  exchangeCode,
  getUserInfo,
  listVideos,
  refreshTokens,
  revokeToken,
  TikTokError,
  type TikTokConfig,
  type TikTokUser,
  type TikTokVideo,
  type TokenSet,
} from "./tiktok";

/**
 * Account service: OAuth completion, encrypted token storage, refresh with rotation,
 * statistics sync, disconnect/remove. Persistence goes through the `Store` interface
 * (Supabase in production, in-memory in tests).
 */

export interface TokenRow {
  account_id: string;
  access_token_enc: string;
  refresh_token_enc: string;
  access_expires_at: string;
  refresh_expires_at: string;
  refresh_lock_until: string | null;
}

export interface AccountRow {
  id: string;
  project_id: string;
  open_id: string;
  status: "active" | "needs_reauth" | "revoked";
  granted_scopes: string[];
}

export interface OAuthStateRow {
  state: string;
  user_id: string;
  project_id: string;
  reconnect_account_id: string | null;
  expires_at: string;
}

export interface AccountProfilePatch {
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  bio_description?: string | null;
  profile_deep_link?: string | null;
  is_verified?: boolean | null;
  follower_count?: number | null;
  following_count?: number | null;
  likes_count?: number | null;
  video_count?: number | null;
  stats_synced_at?: string;
}

export interface Store {
  consumeState(state: string): Promise<OAuthStateRow | null>;
  getAccount(id: string): Promise<AccountRow | null>;
  upsertAccount(row: { project_id: string; open_id: string; granted_scopes: string[]; connected_by: string } & AccountProfilePatch): Promise<AccountRow>;
  updateAccount(id: string, patch: Partial<Pick<AccountRow, "status" | "granted_scopes">> & AccountProfilePatch & { status_reason?: string | null }): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  getTokens(accountId: string): Promise<TokenRow | null>;
  saveTokens(row: Omit<TokenRow, "refresh_lock_until">): Promise<void>;
  /** Sets refresh_lock_until if no live lock exists; returns the row only when the lock was acquired. */
  lockForRefresh(accountId: string, until: Date, now: Date): Promise<TokenRow | null>;
  releaseLock(accountId: string): Promise<void>;
  deleteTokens(accountId: string): Promise<void>;
  upsertDailyStats(row: { account_id: string; day: string; follower_count?: number | null; following_count?: number | null; likes_count?: number | null; video_count?: number | null }): Promise<void>;
  upsertVideos(accountId: string, videos: TikTokVideo[]): Promise<void>;
  log(entry: { actorId: string | null; action: string; projectId: string; accountId: string | null; meta?: Record<string, unknown> }): Promise<void>;
}

export interface Deps {
  store: Store;
  ring: KeyRing;
  tiktok: TikTokConfig;
  fetch?: typeof fetch;
  now?: () => Date;
}

const ACCESS_SAFETY_MS = 5 * 60 * 1000;
const LOCK_MS = 60 * 1000;

export class AccountError extends Error {
  constructor(
    public code: "state_invalid" | "state_expired" | "wrong_account" | "no_tokens" | "needs_reauth" | "locked" | "not_found",
    message: string,
  ) {
    super(message);
  }
}

function tokenRow(accountId: string, t: TokenSet, ring: KeyRing): Omit<TokenRow, "refresh_lock_until"> {
  return {
    account_id: accountId,
    access_token_enc: encrypt(t.accessToken, ring),
    refresh_token_enc: encrypt(t.refreshToken, ring),
    access_expires_at: t.accessExpiresAt.toISOString(),
    refresh_expires_at: t.refreshExpiresAt.toISOString(),
  };
}

export function profilePatch(u: TikTokUser): AccountProfilePatch {
  const patch: AccountProfilePatch = {};
  if (u.display_name !== undefined) patch.display_name = u.display_name;
  if (u.avatar_url !== undefined) patch.avatar_url = u.avatar_url;
  if (u.username !== undefined) patch.username = u.username;
  if (u.bio_description !== undefined) patch.bio_description = u.bio_description;
  if (u.profile_deep_link !== undefined) patch.profile_deep_link = u.profile_deep_link;
  if (u.is_verified !== undefined) patch.is_verified = u.is_verified;
  if (u.follower_count !== undefined) patch.follower_count = u.follower_count;
  if (u.following_count !== undefined) patch.following_count = u.following_count;
  if (u.likes_count !== undefined) patch.likes_count = u.likes_count;
  if (u.video_count !== undefined) patch.video_count = u.video_count;
  return patch;
}

/** OAuth callback: validates the one-time state, exchanges the code, stores encrypted tokens. */
export async function completeConnection(deps: Deps, input: { state: string; code: string }): Promise<AccountRow> {
  const now = deps.now?.() ?? new Date();
  const st = await deps.store.consumeState(input.state);
  if (!st) throw new AccountError("state_invalid", "Cererea de conectare nu mai este validă.");
  if (new Date(st.expires_at) < now) throw new AccountError("state_expired", "Cererea de conectare a expirat.");

  const tokens = await exchangeCode(deps.tiktok, input.code, deps.fetch, now.getTime());

  if (st.reconnect_account_id) {
    const existing = await deps.store.getAccount(st.reconnect_account_id);
    if (!existing) throw new AccountError("not_found", "Contul de reconectat nu mai există.");
    if (existing.open_id !== tokens.openId) {
      await revokeToken(deps.tiktok, tokens.accessToken, deps.fetch).catch(() => undefined);
      throw new AccountError("wrong_account", "Te-ai autentificat cu alt cont TikTok decât cel pe care voiai să-l reconectezi.");
    }
  }

  let user: TikTokUser = {};
  try {
    user = await getUserInfo(tokens.accessToken, tokens.scopes, deps.fetch);
  } catch {
    user = {}; // profile can be synced later; the authorization itself succeeded
  }

  const account = await deps.store.upsertAccount({
    project_id: st.project_id,
    open_id: tokens.openId,
    granted_scopes: tokens.scopes,
    connected_by: st.user_id,
    ...profilePatch(user),
    ...(user.follower_count !== undefined ? { stats_synced_at: now.toISOString() } : {}),
  });
  await deps.store.saveTokens(tokenRow(account.id, tokens, deps.ring));
  await deps.store.updateAccount(account.id, { status: "active", status_reason: null, granted_scopes: tokens.scopes });
  await deps.store.log({
    actorId: st.user_id,
    action: st.reconnect_account_id ? "tiktok.account.reconnected" : "tiktok.account.connected",
    projectId: st.project_id,
    accountId: account.id,
    meta: { scopes: tokens.scopes },
  });
  return account;
}

/** Refreshes one account's tokens. Safe under concurrency: only the lock holder calls TikTok. */
export async function refreshAccount(deps: Deps, accountId: string, actorId: string | null = null): Promise<"refreshed" | "needs_reauth"> {
  const now = deps.now?.() ?? new Date();
  const row = await deps.store.lockForRefresh(accountId, new Date(now.getTime() + LOCK_MS), now);
  if (!row) throw new AccountError("locked", "Reîmprospătarea este deja în curs.");
  const account = await deps.store.getAccount(accountId);
  if (!account) {
    await deps.store.releaseLock(accountId);
    throw new AccountError("not_found", "Contul nu există.");
  }
  try {
    if (new Date(row.refresh_expires_at) <= now) throw new TikTokError("invalid_grant", "Refresh token expired");
    const fresh = await refreshTokens(deps.tiktok, decrypt(row.refresh_token_enc, deps.ring), deps.fetch, now.getTime());
    // Rotation: the old refresh token is dead now, so the new pair must be stored before anything else.
    await deps.store.saveTokens(tokenRow(accountId, fresh, deps.ring));
    if (account.status !== "active" || fresh.scopes.join() !== [...account.granted_scopes].sort().join()) {
      await deps.store.updateAccount(accountId, { status: "active", status_reason: null, granted_scopes: fresh.scopes });
    }
    await deps.store.log({ actorId, action: "tiktok.token.refreshed", projectId: account.project_id, accountId });
    return "refreshed";
  } catch (e) {
    await deps.store.releaseLock(accountId);
    if (e instanceof TikTokError && e.requiresReauth) {
      await deps.store.updateAccount(accountId, { status: "needs_reauth", status_reason: e.code });
      await deps.store.log({ actorId, action: "tiktok.account.needs_reauth", projectId: account.project_id, accountId, meta: { code: e.code } });
      return "needs_reauth";
    }
    throw e;
  }
}

/** Returns a usable access token, refreshing first when it expires within 5 minutes. */
export async function getAccessToken(deps: Deps, accountId: string): Promise<string> {
  const now = deps.now?.() ?? new Date();
  const row = await deps.store.getTokens(accountId);
  if (!row) throw new AccountError("no_tokens", "Contul nu are autorizare activă.");
  if (new Date(row.access_expires_at).getTime() - now.getTime() > ACCESS_SAFETY_MS) return decrypt(row.access_token_enc, deps.ring);
  const result = await refreshAccount(deps, accountId);
  if (result === "needs_reauth") throw new AccountError("needs_reauth", "Contul trebuie reconectat.");
  const next = await deps.store.getTokens(accountId);
  if (!next) throw new AccountError("no_tokens", "Contul nu are autorizare activă.");
  return decrypt(next.access_token_enc, deps.ring);
}

/** Pulls profile, stats and recent videos (only for granted scopes). */
export async function syncAccount(deps: Deps, accountId: string, actorId: string | null = null): Promise<{ videos: number }> {
  const now = deps.now?.() ?? new Date();
  const account = await deps.store.getAccount(accountId);
  if (!account) throw new AccountError("not_found", "Contul nu există.");
  if (account.status !== "active") throw new AccountError("needs_reauth", "Contul trebuie reconectat.");
  const token = await getAccessToken(deps, accountId);
  try {
    const user = await getUserInfo(token, account.granted_scopes, deps.fetch);
    const patch = profilePatch(user);
    const hasStats = user.follower_count !== undefined;
    await deps.store.updateAccount(accountId, { ...patch, ...(hasStats ? { stats_synced_at: now.toISOString() } : {}) });
    if (hasStats) {
      await deps.store.upsertDailyStats({
        account_id: accountId,
        day: now.toISOString().slice(0, 10),
        follower_count: user.follower_count ?? null,
        following_count: user.following_count ?? null,
        likes_count: user.likes_count ?? null,
        video_count: user.video_count ?? null,
      });
    }
    let videos: TikTokVideo[] = [];
    if (account.granted_scopes.includes("video.list")) {
      videos = await listVideos(token, deps.fetch);
      await deps.store.upsertVideos(accountId, videos);
    }
    await deps.store.log({ actorId, action: "tiktok.account.synced", projectId: account.project_id, accountId, meta: { videos: videos.length } });
    return { videos: videos.length };
  } catch (e) {
    if (e instanceof TikTokError && e.requiresReauth) {
      await deps.store.updateAccount(accountId, { status: "needs_reauth", status_reason: e.code });
      throw new AccountError("needs_reauth", "Contul trebuie reconectat.");
    }
    throw e;
  }
}

/** Revokes at TikTok (best effort) and deletes stored tokens. The account row stays as "revoked". */
export async function disconnectAccount(deps: Deps, accountId: string, actorId: string): Promise<void> {
  const account = await deps.store.getAccount(accountId);
  if (!account) throw new AccountError("not_found", "Contul nu există.");
  const row = await deps.store.getTokens(accountId);
  let revoked = false;
  if (row) {
    try {
      await revokeToken(deps.tiktok, decrypt(row.access_token_enc, deps.ring), deps.fetch);
      revoked = true;
    } catch {
      revoked = false; // token may already be invalid; local deletion still happens
    }
  }
  await deps.store.deleteTokens(accountId);
  await deps.store.updateAccount(accountId, { status: "revoked", status_reason: "disconnected" });
  await deps.store.log({ actorId, action: "tiktok.account.disconnected", projectId: account.project_id, accountId, meta: { revokedAtTikTok: revoked } });
}

/** Disconnects, then deletes the account with its stats, videos and group memberships. */
export async function removeAccount(deps: Deps, accountId: string, actorId: string): Promise<void> {
  const account = await deps.store.getAccount(accountId);
  if (!account) throw new AccountError("not_found", "Contul nu există.");
  await disconnectAccount(deps, accountId, actorId);
  await deps.store.log({ actorId, action: "tiktok.account.removed", projectId: account.project_id, accountId: null, meta: { openIdSuffix: account.open_id.slice(-4) } });
  await deps.store.deleteAccount(accountId);
}
