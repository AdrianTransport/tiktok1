# VYRALIO

Private command center for managing authorized TikTok accounts: official OAuth, statistics, publishing, LIVE planning, TikTok Ads and an ElevenLabs content studio.

- Plan and decisions: [`docs/`](docs/) (start with `IMPLEMENTATION-PLAN.md` and `PROGRESS.md`)
- Setup: [`docs/SETUP.md`](docs/SETUP.md)
- Old single-page tool: served at `/legacy/` until it is fully replaced

## Development

```bash
npm ci
cp .env.example .env    # fill in the Supabase values
npm run dev             # http://localhost:5173
npm run typecheck && npm test && npm run build
```

Netlify Functions live in `netlify/functions` (TypeScript `.mts`, routed under `/api/*`), shared server code in `netlify/lib`. Database migrations and RLS tests are in `supabase/`.
