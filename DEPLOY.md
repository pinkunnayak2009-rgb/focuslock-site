# Deploy Guide (`DEPLOY.md`)

## Prerequisites
- Free Cloudflare account (`wrangler login`)
- Free GitHub account (`gh auth login`)

## 1. Create D1 Database & Apply Migrations
```powershell
npx wrangler d1 create focuslock-site-db
# Put the returned database_id into wrangler.toml
npx wrangler d1 migrations apply focuslock-site-db --remote
```

## 2. Configure Turnstile & Secrets
1. Create a free Turnstile widget in Cloudflare Dashboard for `focuslock-site.pinkunnayak1009.workers.dev` (Managed mode).
2. Store secrets in Cloudflare Workers (never in git):
```powershell
npx wrangler secret put TURNSTILE_SITE_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put SESSION_SECRET
# Optional:
npx wrangler secret put NOTIFY_WEBHOOK_URL
```
*(Note: `TURNSTILE_SITE_KEY` is public via `/api/config`, so it can also be set in `[vars]` in `wrangler.toml`.)*

## 3. Deploy
```powershell
.\scripts\verify-deploy.ps1
npx wrangler deploy
```

## 4. Automatic CI Deploy
Push to `main` on GitHub. If `CLOUDFLARE_API_TOKEN` is set in GitHub Repository Secrets, `.github/workflows/deploy.yml` runs `typecheck`, `test`, `verify-deploy.ps1`, and `wrangler deploy`.
