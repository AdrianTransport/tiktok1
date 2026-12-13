import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountRow, OAuthStateRow, Store, TokenRow } from "./accounts";
import type { TikTokVideo } from "./tiktok";

const ACCOUNT_COLS = "id, project_id, open_id, status, granted_scopes";

function check<T>(res: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what} failed (${res.error.code ?? "db"})`);
  return res.data;
}

/** Supabase-backed Store. Must be created with the service-role client. */
export function supabaseStore(db: SupabaseClient): Store {
  return {
    async consumeState(state) {
      // Delete-returning makes the state single-use even under concurrent callbacks.
      const res = await db.from("oauth_states").delete().eq("state", state).select("*").maybeSingle();
      return check(res, "consume state") as OAuthStateRow | null;
    },

    async getAccount(id) {
      const res = await db.from("tiktok_accounts").select(ACCOUNT_COLS).eq("id", id).maybeSingle();
      return check(res, "get account") as AccountRow | null;
    },

    async upsertAccount(row) {
      const res = await db.from("tiktok_accounts").upsert(row, { onConflict: "project_id,open_id" }).select(ACCOUNT_COLS).single();
      return check(res, "upsert account") as AccountRow;
    },

    async updateAccount(id, patch) {
      check(await db.from("tiktok_accounts").update(patch).eq("id", id), "update account");
    },

    async deleteAccount(id) {
      check(await db.from("tiktok_accounts").delete().eq("id", id), "delete account");
    },

    async getTokens(accountId) {
      const res = await db.from("tiktok_tokens").select("*").eq("account_id", accountId).maybeSingle();
      return check(res, "get tokens") as TokenRow | null;
    },

    async saveTokens(row) {
      const now = new Date().toISOString();
      check(
        await db
          .from("tiktok_tokens")
          .upsert({ ...row, refresh_lock_until: null, last_refreshed_at: now, updated_at: now }, { onConflict: "account_id" }),
        "save tokens",
      );
    },

    async lockForRefresh(accountId, until, now) {
      const res = await db
        .from("tiktok_tokens")
        .update({ refresh_lock_until: until.toISOString() })
        .eq("account_id", accountId)
        .or(`refresh_lock_until.is.null,refresh_lock_until.lt.${now.toISOString()}`)
        .select("*")
        .maybeSingle();
      return check(res, "lock tokens") as TokenRow | null;
    },

    async releaseLock(accountId) {
      check(await db.from("tiktok_tokens").update({ refresh_lock_until: null }).eq("account_id", accountId), "release lock");
    },

    async deleteTokens(accountId) {
      check(await db.from("tiktok_tokens").delete().eq("account_id", accountId), "delete tokens");
    },

    async upsertDailyStats(row) {
      check(await db.from("tiktok_account_stats_daily").upsert(row, { onConflict: "account_id,day" }), "upsert stats");
    },

    async upsertVideos(accountId, videos: TikTokVideo[]) {
      if (videos.length === 0) return;
      const now = new Date().toISOString();
      const rows = videos.map((v) => ({
        id: v.id,
        account_id: accountId,
        title: v.title ?? null,
        cover_image_url: v.cover_image_url ?? null,
        share_url: v.share_url ?? null,
        duration: v.duration ?? null,
        created_at_tiktok: v.create_time ? new Date(v.create_time * 1000).toISOString() : null,
        view_count: v.view_count ?? null,
        like_count: v.like_count ?? null,
        comment_count: v.comment_count ?? null,
        share_count: v.share_count ?? null,
        synced_at: now,
      }));
      check(await db.from("tiktok_videos").upsert(rows, { onConflict: "account_id,id" }), "upsert videos");
    },

    async log(entry) {
      const res = await db.from("activity_logs").insert({
        actor_id: entry.actorId,
        action: entry.action,
        project_id: entry.projectId,
        account_id: entry.accountId,
        meta: entry.meta ?? {},
      });
      if (res.error) console.error("activity log failed", res.error.code);
    },
  };
}
