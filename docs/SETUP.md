# VYRALIO — Setup (Phase 1)

## 1. Supabase (one project for staging, one for production)

1. Create a project at supabase.com, region **EU (Frankfurt)**.
2. SQL Editor → run `supabase/migrations/20261213000001_foundation.sql`.
3. Authentication → Sign In / Providers → Email: enabled. **Disable "Allow new users to sign up".**
4. Authentication → Multi-Factor → enable **TOTP**.
5. Authentication → Users → **Add user** with your email and a strong password (12+ characters).
6. Project Settings → API: copy `Project URL`, `anon` key and `service_role` key.

## 2. Netlify environment variables (Site configuration → Environment variables)

| Variable | Scope | Value |
|---|---|---|
| `VITE_SUPABASE_URL` | Builds | Project URL |
| `VITE_SUPABASE_ANON_KEY` | Builds | anon key |
| `SUPABASE_URL` | Functions | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Functions | service_role key (secret) |
| `TOKEN_ENC_KEY` | Functions | output of `openssl rand -base64 32` (secret) |
| `TOKEN_ENC_KEY_VERSION` | Functions | `1` |
| `ADMIN_EMAILS` | Functions | your email |

Use the staging Supabase values for the **Deploy Previews** context and production values for **Production**.

Delete `OPENAI_API_KEY` and `OPENAI_MODEL` (OpenAI is no longer used).

## 3. First login

Open the site → sign in → scan the QR code with an authenticator app → enter the 6-digit code. From then on every login asks for the code.

Check `/api/health` while signed in (browser devtools → Network) — all `config` values should be `true` except `tiktok` until Phase 2.
