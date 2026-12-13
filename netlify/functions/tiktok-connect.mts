import type { Config } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { assertSameOrigin, handle, HttpError, json } from "../lib/http";
import { requireUser, supabaseAdmin } from "../lib/auth";
import { requireEditor, requireAccountEditor } from "../lib/context";
import { buildAuthorizeUrl, configFromEnv } from "../lib/tiktok";

const Body = z.object({
  projectId: z.uuid(),
  reconnectAccountId: z.uuid().optional(),
});

/** Starts the official TikTok OAuth flow for one account. Returns the authorize URL. */
export default handle(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Metodă nepermisă." });
  assertSameOrigin(req, process.env.URL);
  const caller = await requireUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Date invalide.");
  const { projectId, reconnectAccountId } = parsed.data;

  await requireEditor(caller.userId, projectId);
  if (reconnectAccountId && (await requireAccountEditor(caller.userId, reconnectAccountId)) !== projectId) {
    throw new HttpError(400, "Contul nu aparține proiectului.");
  }

  const cfg = configFromEnv();
  if (!cfg) throw new HttpError(503, "Integrarea TikTok nu este configurată pe server.");

  const state = randomBytes(32).toString("base64url");
  const db = supabaseAdmin();
  await db.from("oauth_states").delete().lt("expires_at", new Date().toISOString());
  const { error } = await db.from("oauth_states").insert({
    state,
    user_id: caller.userId,
    project_id: projectId,
    reconnect_account_id: reconnectAccountId ?? null,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  });
  if (error) throw new HttpError(500, "Nu am putut porni conectarea.");

  return json(200, { url: buildAuthorizeUrl(cfg, state) });
});

export const config: Config = {
  path: "/api/tiktok/connect",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
