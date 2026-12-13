import type { Config } from "@netlify/functions";
import { supabaseAdmin } from "../lib/auth";
import { accountDeps, runBounded } from "../lib/context";
import { syncAccount } from "../lib/accounts";

/** Every 6 hours: sync profile, stats and recent videos for accounts not synced in the last 5 hours. */
export default async (): Promise<Response> => {
  const db = supabaseAdmin();
  const stale = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("tiktok_accounts")
    .select("id")
    .eq("status", "active")
    .or(`stats_synced_at.is.null,stats_synced_at.lt.${stale}`)
    .order("stats_synced_at", { ascending: true, nullsFirst: true })
    .limit(20);
  if (error) {
    console.error("sync query failed", error.code);
    return new Response("error", { status: 500 });
  }
  const deps = accountDeps();
  const results = await runBounded(data ?? [], 4, (row) => syncAccount(deps, row.id as string));
  const failed = results.filter((r) => r.status === "rejected").length;
  console.log(`account sync: ${results.length - failed} ok, ${failed} failed`);
  return new Response("ok");
};

export const config: Config = { schedule: "0 */6 * * *" };
