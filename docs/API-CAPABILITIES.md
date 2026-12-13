# VYRALIO — Official API capabilities

Checked against official documentation on 2026-12-13. Out of scope by owner decision: OpenAI, Higgsfield. Re-check before each phase; TikTok changes these often.

## Summary table

| Wanted feature | Official path | Available? | Approval needed |
|---|---|---|---|
| Connect many own TikTok accounts | Login Kit (OAuth 2.0), one authorization per account | Yes | App review (Login Kit) |
| Avatar, display name | `user.info.basic` → `/v2/user/info/` | Yes | Login Kit |
| Username, bio | `user.info.profile` | Yes | Scope approval |
| Followers, following, likes, video count | `user.info.stats` | Yes | Scope approval |
| Per-video views, likes, comments, shares | `video.list` → `/v2/video/list/`, `/v2/video/query/` (public videos only) | Yes | Display API / scope approval |
| Publish video or photo to an account | Content Posting API (Direct Post or Upload-to-inbox) | Yes, with limits | Content Posting API product + **audit** for public posts |
| Schedule posts | Not a TikTok feature via API. VYRALIO stores the schedule and calls Direct Post at the time | Yes (our side) | Same as publishing |
| Join someone's LIVE automatically | — | **No official API** | — |
| Comment in a LIVE via API | — | **No official API** | — |
| Read LIVE comments / viewers / gifts | — | **No official API** (only unofficial reverse-engineered libraries, excluded by our rules) | — |
| Get a stream key / RTMP for own LIVE | Done inside TikTok (LIVE Studio / LIVE Center) for eligible accounts; no public API | Manual only | Account eligibility, not API |
| Ads: campaigns, budgets, targeting, reports | TikTok API for Business — Marketing API | Yes | Separate developer app on TikTok for Business |
| Business account insights | API for Business — Accounts API | Yes | Same |
| ElevenLabs TTS, voices, sound effects, usage | ElevenLabs REST API | Yes | API key (paid plan credits) |

## TikTok details that shape the design

**Login Kit / app review.** Each app must be submitted for review; APIs are inaccessible until the app is approved and its status shows Live. Web apps need a valid redirect URI.

**Tokens (changed November 2026).** The current token docs give access tokens a lifetime of 2 hours and refresh tokens 180 days, and the refresh token now rotates: after a refresh, the old refresh token stops working. Older docs still say 24 h / 365 days. Design rule: refresh proactively, and save the new access token, refresh token and expiry in one transaction; treat the lifetime values from the response (`expires_in`, `refresh_expires_in`) as the source of truth, never hard-code them.

**Partial grants.** A user can approve some scopes and decline others. Read the `scope` field of every token response and disable UI that needs a missing scope.

**Content Posting API — unaudited.** Up to 5 users may post in a 24-hour window, those accounts must be set to private when posting, and all posts are restricted to SELF_ONLY (private) viewing. Posting to a public account returns `unaudited_client_can_only_post_to_private_accounts`. Posts made before the audit stay private afterwards. The audit checks the use case and a required posting UX (privacy selector, commercial-content disclosure, explicit user consent before upload).

**Content Posting API — audited.** Still subject to a 24-hour active-creator cap based on the usage estimate in the audit form. Rate limit is about 6 publish requests per minute per user token (third-party docs; confirm in portal).

**Multiple accounts and duplicate content (policy, not API).** TikTok allows several accounts for authentic channels, but not for platform manipulation or engagement manipulation. Unoriginal, reproduced content without creative changes is ineligible for the For You feed. Severe or circumvention violations can get all of a holder's accounts banned. Consequence for the Publishing Center: one upload may go to several accounts only with per-account edits (caption, hook, cut), and the UI warns on identical posts.

**LIVE.** TikTok for Developers has no LIVE product. The LIVE Control Center can therefore only offer: storing LIVE links, opening them manually per account, scheduling/reminders, sharing links manually, and checklists for own streams. No automatic join, no automatic comments, no LIVE metrics from TikTok.

## Ads (Marketing API)

- Separate registration on TikTok API for Business; approval reportedly takes 2–3 business days.
- Advertisers authorize the app (auth_code → access token).
- Campaign creation is technically instant; VYRALIO will create campaigns **paused** and require explicit approval before activation or budget changes.

## Netlify platform limits relevant to design

- Synchronous functions: short timeout (seconds). Background functions: up to 15 minutes. Scheduled functions: cron, short runtime.
- Video rendering (FFmpeg) does not belong in functions → external worker.
- Confirm exact limits for the current plan before Phase 1.
