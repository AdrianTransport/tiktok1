# VYRALIO — Implementation plan

Working rules: separate branch per phase, deploy preview per PR, tests green before merge, owner approval for merge, `docs/PROGRESS.md` updated per phase, no money or credits spent without explicit approval.

## External approvals to start now (they take days to weeks)

| # | Approval | Where | Needed for |
|---|---|---|---|
| A1 | App review: Login Kit + scopes `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list` | TikTok for Developers | Phase 2 |
| A2 | Content Posting API product, then **Content Posting audit** | TikTok for Developers | Public posts in Phase 4 (before audit: private only, max 5 users/24 h) |
| A3 | TikTok API for Business developer app (Marketing API) | ads.tiktok.com/marketing_api | Phase 6 |
| A4 | ElevenLabs API key with enough credits | ElevenLabs | Phase 7 |

Prerequisites for A1/A2: consistent brand (VYRALIO everywhere), working Privacy Policy and Terms on the domain, demo video of the flow.

## Phases and acceptance criteria

**Phase 0 — Audit & architecture.** Done when: the 5 docs exist and the owner approves them.

**Phase 1 — Supabase, auth, infrastructure.**
- Vite + React + TS app replaces `index.html`; old page kept at `/legacy` until Phase 3.
- Supabase staging + production projects, migrations in repo, RLS on all tables.
- Supabase Auth with MFA for owner; protected routes.
- `netlify.toml` with headers, functions in TS, CI (typecheck, lint, unit tests, gitleaks).
- Security fixes S1–S7 from AUDIT.md; remove the OpenAI `ai-agents` function and its UI button (decision 2026-12-13).
- Accept: login with MFA works on preview; anon key cannot read any table without a session; CI green; Lighthouse security headers present.

**Phase 2 — TikTok Multi-Account Manager.**
- Connect account via official OAuth (one flow per account), store encrypted tokens server-side.
- Accounts list: avatar, name, status, granted scopes, followers/stats when granted.
- Groups per project, multi-select, disconnect/remove (revokes and deletes tokens).
- Scheduled token refresh with rotation, `needs_reauth` status and reconnect button.
- Per-account activity history.
- Accept: 2+ real accounts connected; tokens unreadable from browser and DB as anon/authenticated; forced expiry triggers refresh, old refresh token not reused; revoked account shows "needs reauth"; tests for OAuth state, refresh rotation, RLS.

**Phase 3 — Premium dashboard & design system.** Sidebar layout, tokens, components, mobile layout; overview widgets fed only by real tables (empty states otherwise). Accept: Playwright visual tests desktop + mobile, no hard-coded demo numbers in production build.

**Phase 4 — Publishing Center & calendar.** Upload once, per-account caption/hashtags, schedule, TikTok-required posting UX, status from API only, controlled retry, duplicate warning. Accept: post reaches `published` only after API confirmation; retries idempotent; unaudited mode clearly labelled "private only".

**Phase 5 — LIVE Control Center (manual).** LIVE links, per-account "open" buttons, reminders, share-link copy, own-stream checklist and RTMP notes. No automatic join or comments (no official API). Accept: nothing in the UI claims an automated action.

**Phase 6 — Ads Campaign Manager.** Advertiser connect, campaigns created paused, approval step before activation, spend sync, budget alerts. Accept: no campaign can go active without an approval record.

**Phase 7 — ElevenLabs content studio.** TTS, voice library, voice settings, SFX, audio preview, credit usage; import of externally made video scenes; video worker for compositing, ElevenLabs voice-over, subtitles, branding, 9:16 / 16:9 / 1:1 MP4 export. Cost estimate and approval before each paid run. Accept: every paid call logged in `api_usage` with approval.

**Phase 8 — Marketing engine (no external LLM).** Rule- and statistics-based analysis of synced data, posting-time recommendations, cross-account comparison, template-based scripts, captions, hashtags and ElevenLabs texts. Accept: outputs cite which data they used; no invented stats.

**Phase 9 — Analytics, monitoring, costs.** Cross-account charts, usage dashboard, job health, alerts.

**Phase 10 — Final audit.** Security review, load test of job queue, cost review.

## Estimated running costs (monthly, rough, verify with providers)

| Item | Estimate |
|---|---|
| Netlify | Current Pro plan (already paid); watch build/function credits |
| Supabase | Free tier for Phase 1–2; Pro (~25 USD) when backups/staging separation matter |
| Video worker (VPS) | ~5–15 EUR, only from Phase 7 |
| ElevenLabs | Your existing plan's credits; capped by `spend_limits` |
| TikTok APIs | Free (ad spend separate, only with approval) |
