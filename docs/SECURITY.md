# VYRALIO — Security plan

## Fix now (before Phase 1, on a branch)

1. Delete the `ai-agents` function (OpenAI dropped by owner decision) and remove `OPENAI_API_KEY` / `OPENAI_MODEL` from Netlify env. All future functions: valid Origin, rate limit, Supabase JWT.
2. Add `netlify.toml` with security headers: CSP, HSTS, X-Frame-Options DENY, X-Content-Type-Options, Referrer-Policy, Permissions-Policy.
3. Move `tiktok-sandbox-session-lib.js` to `netlify/lib/`.
4. Remove unused `video.upload` scope from the Sandbox flow.
5. Update privacy policy to describe server-side token storage, ElevenLabs processing, retention and deletion.
6. Make the GitHub repo private.

## Controls for the new platform

| Area | Control |
|---|---|
| Auth | Supabase Auth, TOTP MFA required for owner role, short JWT lifetime |
| Authorization | RLS on every table; functions re-check project membership on every call |
| TikTok tokens | AES-256-GCM, key in env, `key_version` rotation, service-role-only table, never sent to browser |
| Passwords | VYRALIO never asks for TikTok passwords; OAuth only |
| Input | zod schemas on every function; size limits on bodies and uploads; MIME + magic-byte check on media |
| CSRF | API uses `Authorization: Bearer` JWT (no cookie auth) → CSRF not applicable; OAuth uses `state` + PKCE where supported |
| XSS | React escaping, no `dangerouslySetInnerHTML`, strict CSP |
| Rate limiting | Per user and per IP on all functions; stricter on AI and publishing |
| Webhooks | Verify signatures (TikTok, ElevenLabs if used); reject unsigned |
| Spend | `spend_limits` per provider; every paid call checks remaining budget and requires an approval record |
| Duplicate posts | `idempotency_key` unique per target; UI warning for identical caption/media across accounts |
| Logs | `activity_logs` for every write; no tokens or keys in logs; Netlify log drains optional |
| Backups | Supabase daily backups (Pro) + weekly logical dump to storage |
| Environments | Separate Supabase projects for staging and production; deploy previews use staging |
| Secrets in repo | gitleaks in CI; Netlify secret scan stays on |
