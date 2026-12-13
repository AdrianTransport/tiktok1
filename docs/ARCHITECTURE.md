# VYRALIO — Target architecture

## 1. Stack

| Concern | Choice | Why |
|---|---|---|
| Frontend | Vite + React + TypeScript SPA, CSS variables design system | 15 dashboard sections, shared state and reusable components justify moving off the single HTML file. Vite keeps the build static, so Netlify hosting stays the same |
| Hosting | Netlify (existing project `createfolow`) | Already in place; deploy previews per branch |
| API | Netlify Functions in TypeScript (`netlify/functions/*.mts`), shared code in `netlify/lib/` | Keeps all secrets server-side |
| Long jobs | Netlify Background Functions (≤15 min) + Scheduled Functions (cron) | Token refresh, publish polling, stats sync |
| Database | Supabase Postgres with RLS | Relational data, RLS, backups |
| Auth | Supabase Auth (email + TOTP MFA for the admin) | Single admin now, multi-user later |
| Storage | Supabase Storage (private buckets, signed URLs) | Media library, generated audio/video |
| Queue | Postgres `jobs` table + `FOR UPDATE SKIP LOCKED` workers | No extra service; idempotent and resumable |
| Video worker | Small external container (FFmpeg) on a VPS or Render, pulls jobs from the same table | Rendering exceeds serverless limits |
| Secrets | Netlify env vars (functions only); Supabase service-role key never in frontend | |

## 2. High-level flow

```
Browser (SPA) ──JWT──▶ Netlify Functions ──service role──▶ Supabase (Postgres, Storage)
                              │                                  ▲
                              ├──▶ TikTok Login Kit / Display / Content Posting
                              ├──▶ TikTok API for Business (Ads)
                              ├──▶ ElevenLabs
                              └──▶ jobs table ◀── Scheduled/Background fns, Video worker
```

Rules: the browser never talks to TikTok or ElevenLabs directly. Every function verifies the Supabase JWT, checks project membership, validates input (zod), writes an activity log.

## 3. Database schema (Phase 1–2 core, later tables marked)

```sql
-- identity & projects
profiles (id uuid pk = auth.users.id, display_name, created_at)
projects (id uuid pk, owner_id fk profiles, name, slug unique, logo_path, color_primary, color_accent, monthly_budget_cents, created_at)
project_members (project_id fk, user_id fk, role text check (role in ('owner','editor','viewer')), pk(project_id,user_id))

-- TikTok accounts
tiktok_accounts (id uuid pk, project_id fk, open_id text unique, username, display_name, avatar_url,
                 granted_scopes text[], status text check (status in ('active','needs_reauth','revoked')),
                 follower_count int, following_count int, likes_count bigint, video_count int,
                 stats_synced_at timestamptz, created_at, updated_at)
tiktok_tokens  (account_id uuid pk fk tiktok_accounts on delete cascade,
                access_token_enc bytea, refresh_token_enc bytea, key_version int,
                access_expires_at timestamptz, refresh_expires_at timestamptz,
                updated_at timestamptz)          -- RLS enabled, NO policies: service role only
account_groups (id, project_id fk, name)
account_group_members (group_id fk, account_id fk, pk(group_id, account_id))
tiktok_account_stats_daily (account_id fk, day date, followers int, likes bigint, videos int, pk(account_id, day))
tiktok_videos (id text pk, account_id fk, title, cover_url, share_url, created_at_tiktok, duration,
               view_count bigint, like_count int, comment_count int, share_count int, synced_at)

-- publishing (Phase 4)
media_assets (id, project_id, storage_path, kind, duration, width, height, sha256, created_by, created_at)
publish_jobs (id, project_id, media_id, created_by, scheduled_at, status, created_at)
publish_targets (id, publish_job_id fk, account_id fk, caption, hashtags text[], privacy_level,
                 commercial_content jsonb, idempotency_key text unique, tiktok_publish_id,
                 status text check (status in ('draft','queued','uploading','processing','published','failed','cancelled')),
                 error_code, attempts int, published_at)

-- LIVE (Phase 5, manual by design)
live_events (id, project_id, title, live_url, host_account_id null, starts_at, notes, status)

-- ads (Phase 6)
ad_advertisers (id, project_id, advertiser_id text, name, currency, status)
ad_tokens (advertiser_row_id pk, token_enc bytea, ...)                 -- service role only
campaigns (id, advertiser_row_id, tiktok_campaign_id, name, objective, budget_cents, status, approved_by, approved_at)
campaign_metrics_daily (campaign_id, day, spend_cents, impressions, clicks, conversions, pk(campaign_id, day))

-- AI studio (Phase 7–8)
ai_generations (id, project_id, provider -- elevenlabs only for now, kind, prompt, params jsonb, status, cost_estimate, cost_actual, output_path, approved_by, created_at)

-- platform
jobs (id bigserial pk, type text, payload jsonb, run_at timestamptz, status, attempts int, max_attempts int,
      locked_by text, locked_at timestamptz, last_error text, idempotency_key text unique)
api_usage (id, project_id, provider, operation, units numeric, cost_cents numeric, created_at)
activity_logs (id, project_id, account_id null, actor_id, action, target, meta jsonb, created_at)
spend_limits (project_id, provider, monthly_cap_cents, pk(project_id, provider))
```

RLS: every table with `project_id` has select/insert/update policies `exists (select 1 from project_members where ...)`. Token tables have RLS enabled and no policies.

## 4. AI engine (decision 2026-12-13)

OpenAI and Higgsfield are **out of scope**. The AI Marketing Engine runs as local, deterministic logic in functions (rules + statistics on synced TikTok data), extending the existing four local agents. Text generation (scripts, captions, hashtags) uses templates. An `AiProvider` interface is kept so an LLM can be plugged in later without refactoring, but no provider is configured. Video scenes are produced outside VYRALIO and imported into the Media Library; the video worker only composes, adds ElevenLabs voice, subtitles and branding.

## 5. Token encryption

AES-256-GCM in functions, key from `TOKEN_ENC_KEY` (32 bytes, base64), `key_version` column for rotation. Plaintext tokens never leave the function process and are never logged.

## 6. Background jobs

| Job | Trigger | Notes |
|---|---|---|
| `refresh_tokens` | Scheduled, every 30 min | Refresh tokens expiring within 45 min; atomic save of rotated pair; on failure mark `needs_reauth` |
| `sync_stats` | Scheduled, every 6–12 h | `user.info.stats` + `video.list`, writes daily snapshots |
| `publish_target` | Enqueued at `scheduled_at` | Init → upload → poll status → mark `published` only on API confirmation |
| `sync_ads` | Scheduled, daily | Spend & metrics; budget alerts |
| `render_video` | Enqueued | Picked up by external worker |

All jobs: idempotency key, exponential backoff, max attempts, stale-lock recovery (locked_at older than N min → re-queue).

## 7. Frontend structure

```
src/
  app/ (router, layout, sidebar)
  design-system/ (tokens.css, Button, Card, Table, Badge, Modal, Toast, EmptyState)
  features/ overview, accounts, projects, live, publishing, campaigns, studio, library, calendar, analytics, automation, integrations, logs, usage, settings
  lib/ (supabase client, api client, formatters)
```

Visual identity: dark "midnight black" base, electric violet primary, cyan accents, one sans typeface, restrained motion. Desktop sidebar layout and a mobile layout with bottom navigation.
