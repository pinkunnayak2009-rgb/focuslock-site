# Security Policy (`SECURITY.md`)

- **No Secrets in Git**: `ADMIN_TOKEN`, `SESSION_SECRET`, `TURNSTILE_SECRET_KEY`, `NOTIFY_WEBHOOK_URL`, keystores, and `mapping.txt` are never committed.
- **Database Safety**: All D1 queries use parameterized `.bind(...)` statements.
- **Anti-Abuse**: Public forms require server-side Turnstile verification, pass a hidden honeypot check, and enforce daily-salted IP-hash rate limits (`rate_limits`).
- **Diagnostics Sanitization**: Bug report diagnostics are parsed locally first, capped at `200 KB`, restricted to schema `1` or `2` allowlisted fields, and rejected if they contain emails, phone numbers, URLs, or file paths.
- **Admin Auth**: Uses constant-time SHA-256 token verification, login rate limiting, HMAC-SHA256 signed `HttpOnly; Secure; SameSite=Strict` cookies, and `X-CSRF-Token` validation.
- **Headers**: Strict CSP (`script-src 'self' https://challenges.cloudflare.com; style-src 'self'; object-src 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
