# Placeholders & Pending Owner Inputs (`PLACEHOLDERS.md`)

Because `ys start` proceeded with defaults for unprovided inputs, the items below are visible placeholders ready to be swapped in without code changes:

| Item | Current Value / State | Where Used | How to Replace |
|---|---|---|---|
| **App Name** | `FocusLock` (placeholder) | Site copy, metadata, release script | Check that no competing app/trademark conflicts, then find/replace if renaming. |
| **Signed Public Release APK** | `"available": false` (`Coming soon` state in `public/release.json`) | Download section, `release.json` | Sign a release build with a **private release keystore** (never `debug.keystore`), then run `.\scripts\release.ps1 -ApkPath <path>`. |
| **Phone Screenshots (`vivo I2219`)** | Placeholder device frames / vector illustrations (no raw `vivo I2219` screenshots supplied) | `Screenshots` section | Drop real `.png`/`.webp` screenshots into `public/assets/screenshots/` and update `index.html` `<img>` tags. |
| **Public Contact Method** | `"Form only (use the Bug Report / Contact form below)"` | Footer, `/privacy`, `/disclaimer` | Update contact text in `public/index.html`, `public/privacy.html`, `public/disclaimer.html` if adding a public email. |
| **Turnstile Site & Secret Keys** | Configured at deploy (`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`) | `public/index.html`, Worker secrets | Set via Cloudflare Turnstile dashboard + `wrangler secret put TURNSTILE_SECRET_KEY`. |
| **Admin Token & Cookie Secret** | Generated at deploy (`ADMIN_TOKEN`, `SESSION_SECRET`) | `/admin`, Worker secrets | Set via `wrangler secret put ADMIN_TOKEN` and `wrangler secret put SESSION_SECRET`. |
| **Optional Discord/Telegram Webhook** | Not configured (optional) | Worker bug report alert | Set `NOTIFY_WEBHOOK_URL` via `wrangler secret put` if desired later. |
| **Legal Pages** | Marked **"Draft: owner to review"** | `/privacy`, `/disclaimer` | Owner should review legal wording before public promotion. |
