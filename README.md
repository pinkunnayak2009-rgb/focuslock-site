# FocusLock Public Website (`focuslock-site`)

Public landing page, download hub, moderated comments, private bug reporter, and moderation admin for the FocusLock Android app.

## Stack (100% Free Tier)
- **Site & API**: Cloudflare Workers with Static Assets + TypeScript (`src/index.ts`)
- **Database**: Cloudflare D1 (`migrations/0001_init.sql`)
- **Bot Protection**: Cloudflare Turnstile
- **APK Hosting**: GitHub Releases (`scripts/release.ps1`)
- **Cleanup**: Daily Cloudflare Cron Trigger (`0 3 * * *`)

See [FREE_STACK.md](FREE_STACK.md), [CONTENT_CHECK.md](CONTENT_CHECK.md), [PLACEHOLDERS.md](PLACEHOLDERS.md), [DEPLOY.md](DEPLOY.md), [RUNBOOK.md](RUNBOOK.md), and [SECURITY.md](SECURITY.md).

## Local Development
```powershell
npm install
npm run typecheck
npm test
npx wrangler d1 migrations apply focuslock-site-db --local
npx wrangler dev
```
