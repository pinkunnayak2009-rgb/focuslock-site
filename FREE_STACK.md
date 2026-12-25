# FocusLock Public Website — Free Stack & Official Limits

**Checked Date:** `2026-12-25`  
**Selected Architecture:** **Plan A** (Cloudflare Workers with Static Assets + Cloudflare D1 + Cloudflare Turnstile + Cloudflare Cron Trigger + GitHub Releases)

---

## 1. Why Workers (Static Assets) Instead of Cloudflare Pages?
- As of Cloudflare's current documentation (`developers.cloudflare.com`, checked `2026-12-25`), **Cloudflare officially recommends Workers (with Static Assets)** for all new projects instead of Cloudflare Pages.
- Workers Static Assets serves static HTML/CSS/JS/images natively alongside our TypeScript API Worker in a single deployment, on a free `*.workers.dev` subdomain, with zero credit card required.

## 2. Why the APK Lives on GitHub Releases (Not on the Website)
- **Cloudflare Workers Static Assets** enforces a **25 MiB per-file limit** and is designed for web assets, not binary distribution.
- **GitHub Releases** (on a public repository) supports **2 GiB per file**, up to **1,000 assets per release**, and **unlimited bandwidth**.
- Keeping the APK on GitHub Releases also decouples Android binary releases (`scripts/release.ps1`) from website updates and ensures the download remains available even if the Worker API or D1 hits daily limits.

## 3. Why Cloudflare Access Is NOT Used for `/admin`
- Checked `developers.cloudflare.com` (`2026-12-25`): Cloudflare Zero Trust / Access Free (`$0/mo`, up to 50 users) **requires a credit card / payment method on file** during onboarding.
- Per the zero-payment-details rule, `/admin` is protected instead by a **long random `ADMIN_TOKEN` secret** (constant-time SHA-256 comparison), login rate limiting (`rate_limits` D1 table), an HMAC-SHA256 signed `HttpOnly; SameSite=Strict` short-lived session cookie, and CSRF token validation—plus a documented `wrangler d1 execute` CLI fallback.

---

## 4. Service Limits Table (Checked `2026-12-25`)

| Service | Free Tier Limits | Card Required? | What Happens If Limit Is Exceeded |
|---|---|---|---|
| **Cloudflare Workers (Static Assets)** | **Unlimited** static asset requests; **20,000** files/version; **25 MiB** max single file | **No** | Pure static asset requests do not consume daily Worker invocation quota. |
| **Cloudflare Workers (Dynamic API & Cron)** | **100,000** requests/day; **10 ms** CPU time/request; **50** subrequests/invocation | **No** | Dynamic API routes (`/api/*`, `/admin`) return HTTP `429`/error until `00:00 UTC` reset. **Static site & GitHub APK download keep working.** |
| **Cloudflare D1 (SQLite)** | **5,000,000** rows read/day; **100,000** rows written/day; **5 GB** account storage; **500 MB** per DB | **No** | D1 queries fail until `00:00 UTC` reset; comments/bug forms return a friendly retry-later error. **Static site & APK download keep working.** |
| **Cloudflare Turnstile** | **Unlimited** verification requests; up to **20** widgets; **10** hostnames/widget | **No** | Free tier includes Cloudflare branding; off-label removal is Enterprise-only. |
| **Cloudflare Cron Triggers** | Up to **3** triggers/Worker (**5**/account); min 1-min interval; **10 ms** CPU / **15 min** wall time | **No** | Daily cleanup runs once/day; no automatic retries on unhandled exception. |
| **GitHub Releases (Public Repo)** | **2 GiB** max per file; **1,000** assets/release; **unlimited** total size & bandwidth | **No** | N/A for a ~17–18 MB APK. |
| **GitHub Actions (Public Repo)** | **Free & unlimited** standard runner minutes; **6 h**/job; **20** concurrent jobs; **10 GB** cache | **No** | Deployments can also run manually via `npx wrangler deploy`. |
