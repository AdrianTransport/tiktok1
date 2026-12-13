import { supabaseAdmin } from "./auth";
import { keyRingFromEnv } from "./crypto";
import { configFromEnv } from "./tiktok";
import { supabaseStore } from "./store";
import { HttpError } from "./http";
import type { Deps } from "./accounts";

/** Builds the account-service dependencies from environment variables. */
export function accountDeps(): Deps {
  const tiktok = configFromEnv();
  if (!tiktok) throw new HttpError(503, "Integrarea TikTok nu este configurată pe server.");
  let ring;
  try {
    ring = keyRingFromEnv();
  } catch {
    throw new HttpError(503, "Cheia de criptare a tokenurilor nu este configurată.");
  }
  return { store: supabaseStore(supabaseAdmin()), ring, tiktok };
}

/** Throws 403 unless the user is owner/editor of the project. */
export async function requireEditor(userId: string, projectId: string): Promise<void> {
  const { data, error } = await supabaseAdmin()
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new HttpError(500, "Eroare la verificarea permisiunilor.");
  if (!data || !["owner", "editor"].includes(data.role as string)) throw new HttpError(403, "Nu ai drepturi pe acest proiect.");
}

/** Looks up an account's project and checks edit rights; returns the project id. */
export async function requireAccountEditor(userId: string, accountId: string): Promise<string> {
  const { data, error } = await supabaseAdmin().from("tiktok_accounts").select("project_id").eq("id", accountId).maybeSingle();
  if (error) throw new HttpError(500, "Eroare la citirea contului.");
  if (!data) throw new HttpError(404, "Contul nu există.");
  await requireEditor(userId, data.project_id as string);
  return data.project_id as string;
}

/** Runs tasks with bounded concurrency; never throws, returns per-task outcomes. */
export async function runBounded<T>(items: T[], limit: number, fn: (item: T) => Promise<unknown>): Promise<PromiseSettledResult<unknown>[]> {
  const results: PromiseSettledResult<unknown>[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await fn(items[i]!) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
