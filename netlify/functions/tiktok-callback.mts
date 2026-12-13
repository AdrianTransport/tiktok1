import type { Config } from "@netlify/functions";
import { AccountError, completeConnection } from "../lib/accounts";
import { accountDeps } from "../lib/context";
import { TikTokError } from "../lib/tiktok";

function back(params: Record<string, string>): Response {
  const qs = new URLSearchParams(params).toString();
  return new Response(null, { status: 302, headers: { Location: `/accounts?${qs}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

/** TikTok redirects here after the owner approves (or denies) access. */
export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") return new Response("Method Not Allowed", { status: 405 });
  const url = new URL(req.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (url.searchParams.get("error")) return back({ error: "denied" });
  if (!/^[A-Za-z0-9_-]{43,}$/.test(state) || !code || code.length > 2048) return back({ error: "state_invalid" });

  try {
    const account = await completeConnection(accountDeps(), { state, code });
    return back({ connected: account.id });
  } catch (e) {
    if (e instanceof AccountError) return back({ error: e.code });
    if (e instanceof TikTokError) {
      console.error("tiktok oauth error", e.code, e.logId ?? "");
      return back({ error: "tiktok" });
    }
    console.error("callback failed", e instanceof Error ? e.message : "unknown");
    return back({ error: "server" });
  }
};

export const config: Config = {
  path: "/api/tiktok/callback",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
