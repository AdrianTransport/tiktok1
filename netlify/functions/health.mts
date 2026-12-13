import type { Config } from "@netlify/functions";
import { handle, json } from "../lib/http";
import { requireUser } from "../lib/auth";
import { keyRingFromEnv } from "../lib/crypto";

/** Authenticated health check: reports which server-side settings exist, never their values. */
export default handle(async (req) => {
  if (req.method !== "GET") return json(405, { error: "Metodă nepermisă." });
  const caller = await requireUser(req, { mfa: false });

  let tokenKey = false;
  try {
    keyRingFromEnv();
    tokenKey = true;
  } catch {
    tokenKey = false;
  }

  return json(200, {
    ok: true,
    user: { id: caller.userId, aal: caller.aal },
    config: {
      supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
      tokenEncryptionKey: tokenKey,
      adminAllowlist: Boolean(process.env.ADMIN_EMAILS),
      tiktok: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET && process.env.TIKTOK_REDIRECT_URI),
    },
    context: process.env.CONTEXT ?? "unknown",
  });
});

export const config: Config = {
  path: "/api/health",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
