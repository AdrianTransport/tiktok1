# VYRALIO — Progress

| Date | Phase | Status | Notes |
|---|---|---|---|
| 2026-12-13 | Phase 0 — Audit & architecture | Approved | AUDIT, ARCHITECTURE, IMPLEMENTATION-PLAN, API-CAPABILITIES, SECURITY written |
| 2026-12-13 | Phase 0 | Scope change | OpenAI and Higgsfield removed from scope; AI engine local-only, ElevenLabs kept |
| 2026-12-13 | Phase 1 — Foundation | PR #1 | Vite+React+TS app, Supabase auth with mandatory TOTP MFA, foundation migration + RLS tests, `/api/health`, AES-256-GCM key ring, security headers + CSP, CI (typecheck, unit, RLS, gitleaks), OpenAI removed, Carmonela leftovers archived, privacy/terms rewritten |
| 2026-12-13 | Phase 2 — TikTok Multi-Account Manager | In review (branch `phase-2-accounts`) | Accounts, encrypted tokens, OAuth states, groups, daily stats, videos (migration 0002 + RLS tests); official OAuth connect/reconnect with one-time state; refresh with rotation and row lock; scheduled refresh (30 min) and sync (6 h); disconnect (revoke + delete tokens) and remove; Projects, TikTok Accounts, API Integrations, Activity Logs pages; old test/Sandbox OAuth functions removed |

## Phase 1 — open items for the owner

- Create Supabase staging + production projects and set Netlify env vars (see `SETUP.md`).
- Review the new Privacy Policy and Terms (needed for TikTok app review).
- Make the GitHub repo private.

## Phase 2 — open items for the owner

- Add the new Redirect URI in TikTok for Developers and set `TIKTOK_*` env vars (`SETUP.md` §4).
- Submit the TikTok app for review (Login Kit + scopes); until then only Sandbox test users can connect.
- Acceptance check after setup: connect 2 real accounts, run “Sincronizează”, disconnect one and confirm it shows “Deconectat”.
