import type { Config } from "@netlify/functions";
import { z } from "zod";
import { assertSameOrigin, handle, HttpError, json } from "../lib/http";
import { requireUser } from "../lib/auth";
import { accountDeps, requireAccountEditor } from "../lib/context";
import { AccountError, disconnectAccount, refreshAccount, removeAccount, syncAccount } from "../lib/accounts";
import { TikTokError } from "../lib/tiktok";

const Body = z.object({
  accountId: z.uuid(),
  action: z.enum(["sync", "refresh", "disconnect", "remove"]),
});

/** Owner/editor actions on one connected account. */
export default handle(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Metodă nepermisă." });
  assertSameOrigin(req, process.env.URL);
  const caller = await requireUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Date invalide.");
  const { accountId, action } = parsed.data;
  await requireAccountEditor(caller.userId, accountId);
  const deps = accountDeps();

  try {
    switch (action) {
      case "sync":
        return json(200, { ok: true, ...(await syncAccount(deps, accountId, caller.userId)) });
      case "refresh":
        return json(200, { ok: true, result: await refreshAccount(deps, accountId, caller.userId) });
      case "disconnect":
        await disconnectAccount(deps, accountId, caller.userId);
        return json(200, { ok: true });
      case "remove":
        await removeAccount(deps, accountId, caller.userId);
        return json(200, { ok: true });
    }
  } catch (e) {
    if (e instanceof AccountError) {
      const status = e.code === "not_found" ? 404 : e.code === "locked" ? 409 : 422;
      return json(status, { error: e.message, code: e.code });
    }
    if (e instanceof TikTokError) return json(502, { error: "TikTok a refuzat cererea. Încearcă din nou mai târziu.", code: e.code });
    throw e;
  }
});

export const config: Config = {
  path: "/api/tiktok/account",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
