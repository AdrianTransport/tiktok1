/** Small helpers shared by all Netlify Functions (v2 / Web Request API). */

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Extracts the bearer token or throws 401. */
export function bearerToken(req: Request): string {
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/.exec(header);
  if (!m) throw new HttpError(401, "Autentificare necesară.");
  return m[1]!;
}

/**
 * For state-changing requests: the Origin header must be present and equal to the site origin.
 * Missing Origin is rejected (curl/scripts must not bypass this).
 */
export function assertSameOrigin(req: Request, siteUrl: string | undefined): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin || !siteUrl) throw new HttpError(403, "Origine lipsă.");
  let ok = false;
  try {
    ok = new URL(origin).origin === new URL(siteUrl).origin;
  } catch {
    ok = false;
  }
  if (!ok) throw new HttpError(403, "Origine nepermisă.");
}

/** Wraps a handler so thrown HttpErrors become JSON responses and nothing else leaks. */
export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      console.error("unhandled", e instanceof Error ? e.message : "unknown");
      return json(500, { error: "Eroare internă." });
    }
  };
}
