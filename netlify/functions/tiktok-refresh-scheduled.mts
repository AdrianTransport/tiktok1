import type { Config } from "@netlify/functions";
import { supabaseAdmin } from "../lib/auth";
import { accountDeps, runBounded } from "../lib/context";
import { refreshAccount } from "../lib/accounts";

/** Every 30 minutes: refresh tokens that expire within 45 minutes. Rotation-safe via row locks. */
export default async (): Promise<Response> => {
  const db = supabaseAdmin();
  const horizon = new Date(Date.now() + 45 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("tiktok_tokens")
    .select("account_id, tiktok_accounts!inner(status)")
    .lt("access_expires_at", horizon)
    .eq("tiktok_accounts.status", "active")
    .limit(50);
  if (error) {
    console.error("refresh query failed", error.code);
    return new Response("error", { status: 500 });
  }
  const deps = accountDeps();
  const results = await runBounded(data ?? [], 5, (row) => refreshAccount(deps, row.account_id as string));
  const failed = results.filter((r) => r.status === "rejected").length;
  await db.from("oauth_states").delete().lt("expires_at", new Date().toISOString());
  console.log(`token refresh: ${results.length - failed} ok, ${failed} failed`);
  return new Response("ok");
};

export const config: Config = { schedule: "*/30 * * * *" };
