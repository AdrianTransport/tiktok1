# VYRALIO — Audit (Phase 0)

Date: 2026-12-13 · Commit audited: `c85b403` (branch `main`, repo `AdrianTransport/tiktok1`) · Production: https://createfolow.netlify.app

## 1. Current architecture

| Layer | What exists |
|---|---|
| Frontend | One static file, `index.html` (~65 KB, 225 lines, inline CSS + inline JS, no build step) |
| Backend | 7 Netlify Functions (Node 24, CommonJS, no dependencies) |
| Data | Browser `localStorage` only. No database, no user accounts |
| Automation | GitHub Action commits `plan-zilnic.json` daily at 07:15 UTC |
| Config | No `netlify.toml`, no `_headers`, no `package.json`, no tests |
| Other | `promovare_carmonela.py` (CLI), `privacy.html`, `terms.html`, 2 TikTok domain-verification files |

## 2. Feature inventory

| Module (UI section) | Status | Notes |
|---|---|---|
| Dashboard: daily idea, follower log, goal | Works (local) | Manual follower count, stored in browser |
| Content ideas / action plan | Works (static) | Hard-coded idea list |
| LIVE Coach (`#live-coach`) | Simulated | Rule-based tips; reads no LIVE data |
| Growth Engine (`#growth-engine`) | Works (local) | Template text generator |
| Automation Center (`#automation-center`) | Simulated | Calendar generator; publishing not connected |
| Adaptive algorithm (`#learning-engine`) | Works (local) | Compares manually entered metrics |
| Pilot video library (`#pilot-video-library`) | Works (local) | 3 hard-coded video IDs of @cristianweb.ro, manual metrics, CSV export |
| Agent Center (`#agent-center`) | Partly works | 4 local "agents" = templates; AI mode calls `ai-agents` function (needs `OPENAI_API_KEY`) |
| TikTok OAuth (production app) | Test only | `tiktok-login` → `tiktok-callback`; token discarded after reading display name |
| TikTok OAuth (Sandbox app) | Test only | Encrypted 1-hour session cookie; requests `video.upload` but nothing uses it |
| Daily plan (GitHub Action) | Works, wrong brand | Generates content for `@carmonela`, not VYRALIO / @cristianweb.ro |

Conclusion: nothing in the app currently reads real TikTok data or publishes anything. Every metric is entered by hand.

## 3. Environment variables (names only, values not read)

Referenced in code: `OPENAI_API_KEY`, `OPENAI_MODEL`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`, `TIKTOK_SANDBOX_CLIENT_KEY`, `TIKTOK_SANDBOX_CLIENT_SECRET`, `TIKTOK_SANDBOX_SESSION_SECRET`, plus Netlify built-ins `URL`, `DEPLOY_PRIME_URL`.
Netlify's secret scan on the last deploy found no leaked secrets in the 17 deployed files.

## 4. Security findings

| # | Severity | Finding |
|---|---|---|
| S1 | High | `ai-agents` origin check only runs when an `Origin` header is present; no rate limit. Anyone can call it with `curl` and spend the OpenAI budget once a key is set |
| S2 | Medium | No security headers (CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy) |
| S3 | Medium | `tiktok-sandbox-session-lib.js` sits in `netlify/functions/`, so it is deployed as a public function with no handler |
| S4 | Medium | Privacy policy says data stays in localStorage only; in reality tokens are put in a cookie and metrics are sent to OpenAI |
| S5 | Low | Sandbox requests `video.upload` scope without using it (least-privilege; hurts app review) |
| S6 | Low | Sandbox redirect URI and allowed origin are hard-coded to the production domain (deploy previews break) |
| S7 | Low | `user/info` responses not checked for `res.ok` in callbacks |
| S8 | Low | Repo is public and contains account names and pilot numbers |
| S9 | Info | Refresh tokens are stored but never used; TikTok now rotates refresh tokens on every refresh (see API-CAPABILITIES.md), so the future token store must save the new pair atomically |

Done well: OAuth `state` is random, HttpOnly and compared with `timingSafeEqual`; AES-256-GCM session sealing; frontend uses `textContent` only (no `innerHTML`), so XSS surface is minimal; AI endpoint validates input strictly and caps output.

## 5. Operational / quality findings

- Daily bot commit triggers a full production deploy every day (wasted build credits). The frontend already reads the plan from `raw.githubusercontent.com`, so the deploy is unnecessary.
- Brand inconsistency: "Carmonela Studio" in callback pages, `privacy.html`, `terms.html`, README, localStorage keys, Python script, daily plan. TikTok app review requires consistent app name / site / policy.
- Contradictory pilot target: 11,880 vs 21,780 followers in different places.
- README still describes GitHub Pages hosting.
- Single 65 KB file with inline everything is not maintainable at the size of the planned product.
- No tests, no CI checks, no staging separation beyond Netlify deploy previews.

## Decision log

- 2026-12-13: OpenAI and Higgsfield dropped. S1 is resolved by deleting `ai-agents` rather than hardening it.

## 6. What can be reused

- OAuth state handling and the AES-GCM seal/unseal helpers (port to TypeScript, move to a shared lib).
- Input validation pattern of `ai-agents` (the function itself is removed).
- Copy, idea lists and the manual-metrics logic (becomes the fallback when an account has not granted stats scopes).
- Domain verification files (keep at site root).

## 7. What must be refactored or removed

- Replace `index.html` monolith with a typed SPA (see ARCHITECTURE.md).
- Replace localStorage with Supabase tables; keep a one-time import of existing local pilot data.
- Remove the two "test only" OAuth flows; replace with one production OAuth flow that stores tokens server-side.
- Remove or relabel simulated modules (LIVE Coach, Automation Center) until they are backed by real functions.
- Remove `promovare_carmonela.py` and the Carmonela daily plan, or move them to an `archive/` folder.
