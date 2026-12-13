import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { bearerToken, HttpError } from "./http";

let admin: SupabaseClient | null = null;

/** Service-role client. Only ever used inside functions. */
export function supabaseAdmin(): SupabaseClient {
  if (admin) return admin;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(503, "Supabase nu este configurat pe server.");
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

export interface Caller {
  userId: string;
  email: string | null;
  aal: string;
}

/** Reads the `aal` claim from a JWT that Supabase has already validated. */
export function aalFromJwt(token: string): string {
  const part = token.split(".")[1];
  if (!part) return "aal1";
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { aal?: unknown };
    return typeof payload.aal === "string" ? payload.aal : "aal1";
  } catch {
    return "aal1";
  }
}

/**
 * Verifies the Supabase session token server-side and enforces MFA (aal2) by default.
 * Also enforces ADMIN_EMAILS when set, so a stray sign-up cannot use the API.
 */
export async function requireUser(req: Request, opts: { mfa?: boolean } = {}): Promise<Caller> {
  const token = bearerToken(req);
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Sesiune invalidă sau expirată.");
  const aal = aalFromJwt(token);
  if (opts.mfa !== false && aal !== "aal2") throw new HttpError(403, "Este necesară autentificarea în doi pași.");
  const allow = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const email = data.user.email?.toLowerCase() ?? null;
  if (allow.length > 0 && (!email || !allow.includes(email))) throw new HttpError(403, "Cont neautorizat.");
  return { userId: data.user.id, email, aal };
}

/** Append-only activity log written with the service role. Never include secrets in `meta`. */
export async function logActivity(entry: {
  actorId: string;
  action: string;
  projectId?: string | null;
  accountId?: string | null;
  target?: string | null;
  meta?: Record<string, unknown>;
}): Promise<void> {
  const { error } = await supabaseAdmin()
    .from("activity_logs")
    .insert({
      actor_id: entry.actorId,
      action: entry.action,
      project_id: entry.projectId ?? null,
      account_id: entry.accountId ?? null,
      target: entry.target ?? null,
      meta: entry.meta ?? {},
    });
  if (error) console.error("activity log failed", error.code);
}
