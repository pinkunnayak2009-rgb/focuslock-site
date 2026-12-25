import {
  SECURITY_HEADERS,
  constantTimeTokenEqual,
  containsBlockedWord,
  containsUrl,
  sha256Hex,
  signSessionPayload,
  validateAndSanitizeDiagnostics,
  verifySessionToken,
} from "./security";

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  SITE_ORIGIN: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  ADMIN_TOKEN?: string;
  SESSION_SECRET?: string;
  NOTIFY_WEBHOOK_URL?: string;
  ALLOW_LOCAL_DEV?: string;
}

const SESSION_COOKIE = "fl_admin_session";
const DAY_MS = 86_400_000;

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function isOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  if (origin === env.SITE_ORIGIN) return true;
  if (env.ALLOW_LOCAL_DEV === "true" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return true;
  }
  return false;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  if (origin && isOriginAllowed(request, env)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Vary": "Origin",
    };
  }
  return {};
}

async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const ct = request.headers.get("Content-Type") || "";
  if (!ct.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.");
  }
  const contentLen = Number(request.headers.get("Content-Length") || 0);
  if (contentLen > maxBytes) {
    throw new HttpError(413, "Request body too large.");
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new HttpError(413, "Request body too large.");
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(buf));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new HttpError(400, "Invalid JSON payload.");
    }
    return parsed as Record<string, unknown>;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Malformed JSON.");
  }
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function dailyIpHash(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  const day = new Date().toISOString().slice(0, 10);
  const salt = env.SESSION_SECRET || env.SITE_ORIGIN;
  return sha256Hex(`${day}:${salt}:${ip}`);
}

async function checkAndIncrementRateLimit(
  db: D1Database,
  ipHash: string,
  bucket: string,
  maxPerHour: number,
  maxPerDay: number,
): Promise<boolean> {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const hourKey = iso.slice(0, 13);
  const dayKey = iso.slice(0, 10);

  const hourRow = await db
    .prepare("SELECT count FROM rate_limits WHERE ip_hash = ? AND bucket = ? AND window_key = ?")
    .bind(ipHash, bucket, hourKey)
    .first<{ count: number }>();
  if ((hourRow?.count ?? 0) >= maxPerHour) return false;

  const dayRow = await db
    .prepare("SELECT count FROM rate_limits WHERE ip_hash = ? AND bucket = ? AND window_key = ?")
    .bind(ipHash, bucket, dayKey)
    .first<{ count: number }>();
  if ((dayRow?.count ?? 0) >= maxPerDay) return false;

  await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, bucket, window_key, count, created_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(ip_hash, bucket, window_key) DO UPDATE SET count = count + 1`,
    )
    .bind(ipHash, bucket, hourKey, now)
    .run();

  await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, bucket, window_key, count, created_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(ip_hash, bucket, window_key) DO UPDATE SET count = count + 1`,
    )
    .bind(ipHash, bucket, dayKey, now)
    .run();

  return true;
}

async function verifyTurnstile(token: string, ip: string | null, env: Env): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return false;
  if (!token || token.length < 10) return false;
  const form = new URLSearchParams();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", token);
  if (ip) form.set("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

function getCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function requireAdmin(
  request: Request,
  env: Env,
  requireCsrf: boolean,
): Promise<{ csrfToken: string }> {
  const secret = env.SESSION_SECRET || env.ADMIN_TOKEN;
  if (!secret || !env.ADMIN_TOKEN) {
    throw new HttpError(503, "Admin credentials not configured.");
  }
  const cookie = getCookie(request, SESSION_COOKIE);
  if (!cookie) throw new HttpError(401, "Unauthorized.");
  const verified = await verifySessionToken(cookie, secret);
  if (!verified.valid || !verified.csrfToken) throw new HttpError(401, "Unauthorized.");
  if (requireCsrf) {
    const hdr = request.headers.get("X-CSRF-Token") || "";
    if (!(await constantTimeTokenEqual(hdr, verified.csrfToken))) {
      throw new HttpError(403, "Invalid CSRF token.");
    }
  }
  return { csrfToken: verified.csrfToken };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (!isOriginAllowed(request, env)) {
      return jsonResponse({ error: "Origin not allowed." }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(request, env),
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-CSRF-Token",
          ...SECURITY_HEADERS,
        },
      });
    }

    const cors = corsHeaders(request, env);

    try {
      if (path === "/api/config" && request.method === "GET") {
        return jsonResponse({ turnstileSiteKey: env.TURNSTILE_SITE_KEY || "" }, 200, cors);
      }

      if (path === "/api/comments" && request.method === "GET") {
        const cursor = url.searchParams.get("cursor");
        let rows: D1Result<Record<string, unknown>>;
        if (cursor && /^\d+:\d+$/.test(cursor)) {
          const [cTime, cId] = cursor.split(":").map(Number);
          rows = await env.DB.prepare(
            `SELECT id, nickname, body, owner_reply AS ownerReply, created_at AS createdAt
             FROM comments
             WHERE status = 'approved' AND (created_at < ? OR (created_at = ? AND id < ?))
             ORDER BY created_at DESC, id DESC
             LIMIT 21`,
          )
            .bind(cTime, cTime, cId)
            .all();
        } else {
          rows = await env.DB.prepare(
            `SELECT id, nickname, body, owner_reply AS ownerReply, created_at AS createdAt
             FROM comments
             WHERE status = 'approved'
             ORDER BY created_at DESC, id DESC
             LIMIT 21`,
          ).all();
        }
        const list = rows.results || [];
        const hasMore = list.length > 20;
        const items = hasMore ? list.slice(0, 20) : list;
        const last = items[items.length - 1] as { createdAt?: number; id?: number } | undefined;
        const nextCursor = hasMore && last ? `${last.createdAt}:${last.id}` : null;
        return jsonResponse({ items, nextCursor }, 200, cors);
      }

      if (path === "/api/comments" && request.method === "POST") {
        const body = await readJsonBody(request, 4 * 1024);
        if (String(body.website || "").trim().length > 0) {
          return jsonResponse({ error: "Submission rejected." }, 400, cors);
        }
        const turnstileOk = await verifyTurnstile(
          String(body.turnstileToken || ""),
          request.headers.get("CF-Connecting-IP"),
          env,
        );
        if (!turnstileOk) {
          return jsonResponse({ error: "Verification failed." }, 400, cors);
        }

        const nickname = String(body.nickname || "").trim().slice(0, 24);
        const text = String(body.body || "").trim();
        if (text.length < 2 || text.length > 500) {
          return jsonResponse({ error: "Comment must be 2 to 500 characters." }, 400, cors);
        }
        if (containsUrl(text) || containsUrl(nickname)) {
          return jsonResponse({ error: "Links are not allowed in comments." }, 400, cors);
        }
        if (containsBlockedWord(text) || containsBlockedWord(nickname)) {
          return jsonResponse({ error: "Comment contains blocked words." }, 400, cors);
        }

        const ipHash = await dailyIpHash(request, env);
        const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, "comment", 3, 10);
        if (!allowed) {
          return jsonResponse({ error: "Rate limit exceeded. Try again later." }, 429, cors);
        }

        const now = Date.now();
        const dup = await env.DB.prepare(
          "SELECT id FROM comments WHERE ip_hash = ? AND body = ? AND created_at > ?",
        )
          .bind(ipHash, text, now - DAY_MS)
          .first();
        if (dup) {
          return jsonResponse({ error: "Duplicate comment detected." }, 409, cors);
        }

        await env.DB.prepare(
          `INSERT INTO comments (nickname, body, status, ip_hash, created_at, updated_at)
           VALUES (?, ?, 'pending', ?, ?, ?)`,
        )
          .bind(nickname, text, ipHash, now, now)
          .run();

        return jsonResponse({ ok: true, status: "pending" }, 201, cors);
      }

      const flagMatch = path.match(/^\/api\/comments\/(\d+)\/flag$/);
      if (flagMatch && request.method === "POST") {
        const ipHash = await dailyIpHash(request, env);
        const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, "flag", 10, 30);
        if (!allowed) {
          return jsonResponse({ error: "Rate limit exceeded." }, 429, cors);
        }
        const id = Number(flagMatch[1]);
        await env.DB.prepare(
          "UPDATE comments SET flagged_count = flagged_count + 1, updated_at = ? WHERE id = ? AND status = 'approved'",
        )
          .bind(Date.now(), id)
          .run();
        return jsonResponse({ ok: true }, 200, cors);
      }

      if (path === "/api/known-issues" && request.method === "GET") {
        const rows = await env.DB.prepare(
          `SELECT id, title, status, affected_versions AS affectedVersions, fixed_in AS fixedIn
           FROM known_issues ORDER BY updated_at DESC LIMIT 50`,
        ).all();
        return jsonResponse({ items: rows.results || [] }, 200, cors);
      }

      if (path === "/api/reports" && request.method === "POST") {
        const body = await readJsonBody(request, 250 * 1024);
        if (String(body.website || "").trim().length > 0) {
          return jsonResponse({ error: "Submission rejected." }, 400, cors);
        }
        const turnstileOk = await verifyTurnstile(
          String(body.turnstileToken || ""),
          request.headers.get("CF-Connecting-IP"),
          env,
        );
        if (!turnstileOk) {
          return jsonResponse({ error: "Verification failed." }, 400, cors);
        }

        const ipHash = await dailyIpHash(request, env);
        const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, "report", 5, 15);
        if (!allowed) {
          return jsonResponse({ error: "Rate limit exceeded. Try again later." }, 429, cors);
        }

        const title = String(body.title || "").trim().slice(0, 120);
        const whatHappened = String(body.whatHappened || "").trim().slice(0, 1500);
        const steps = String(body.steps || "").trim().slice(0, 1500);
        const expected = String(body.expected || "").trim().slice(0, 400);
        const actual = String(body.actual || "").trim().slice(0, 400);
        const severity = String(body.severity || "medium");
        const appVersion = String(body.appVersion || "").trim().slice(0, 32);

        if (!title || !whatHappened || !steps || !expected || !actual || !appVersion) {
          return jsonResponse({ error: "All required bug report fields must be filled." }, 400, cors);
        }
        if (!["low", "medium", "high", "critical"].includes(severity)) {
          return jsonResponse({ error: "Invalid severity." }, 400, cors);
        }

        const contactEmail = String(body.contactEmail || "").trim().slice(0, 120);
        const emailConsent = Boolean(body.emailConsent);
        if (contactEmail && !emailConsent) {
          return jsonResponse({ error: "Consent is required when providing an email." }, 400, cors);
        }

        let diagnosticsJson: string | null = null;
        if (body.diagnostics !== null && body.diagnostics !== undefined) {
          try {
            const sanitized = validateAndSanitizeDiagnostics(body.diagnostics);
            diagnosticsJson = JSON.stringify(sanitized);
          } catch (err) {
            return jsonResponse(
              { error: err instanceof Error ? err.message : "Invalid diagnostics JSON." },
              400,
              cors,
            );
          }
        }

        const refBytes = crypto.getRandomValues(new Uint8Array(4));
        const referenceId =
          "FL-" +
          Array.from(refBytes)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase();
        const now = Date.now();

        await env.DB.prepare(
          `INSERT INTO reports (
             reference_id, title, what_happened, steps, expected, actual, severity,
             app_version, phone_model, android_version, contact_email, email_consent,
             diagnostics_json, status, ip_hash, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
        )
          .bind(
            referenceId,
            title,
            whatHappened,
            steps,
            expected,
            actual,
            severity,
            appVersion,
            String(body.phoneModel || "").trim().slice(0, 64) || null,
            String(body.androidVersion || "").trim().slice(0, 32) || null,
            contactEmail || null,
            emailConsent ? 1 : 0,
            diagnosticsJson,
            ipHash,
            now,
          )
          .run();

        if (env.NOTIFY_WEBHOOK_URL) {
          fetch(env.NOTIFY_WEBHOOK_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content: `FocusLock bug report ${referenceId} [${severity}]: ${title}`,
            }),
          }).catch(() => {});
        }

        return jsonResponse({ ok: true, referenceId }, 201, cors);
      }

      if (path === "/api/admin/login" && request.method === "POST") {
        if (!env.ADMIN_TOKEN) {
          return jsonResponse({ error: "Admin login disabled." }, 503, cors);
        }
        const ipHash = await dailyIpHash(request, env);
        const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, "admin_login", 5, 15);
        if (!allowed) {
          return jsonResponse({ error: "Too many login attempts." }, 429, cors);
        }
        const body = await readJsonBody(request, 2048);
        const supplied = String(body.token || "");
        if (!(await constantTimeTokenEqual(supplied, env.ADMIN_TOKEN))) {
          return jsonResponse({ error: "Invalid credentials." }, 401, cors);
        }
        const secret = env.SESSION_SECRET || env.ADMIN_TOKEN;
        const csrfBytes = crypto.getRandomValues(new Uint8Array(16));
        const csrfToken = Array.from(csrfBytes)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const expMs = Date.now() + 3600_000;
        const signed = await signSessionPayload(`${expMs}:${csrfToken}`, secret);
        const secureFlag = url.protocol === "https:" ? "; Secure" : "";
        return jsonResponse(
          { ok: true, csrfToken },
          200,
          {
            ...cors,
            "Set-Cookie": `${SESSION_COOKIE}=${encodeURIComponent(signed)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600${secureFlag}`,
          },
        );
      }

      if (path === "/api/admin/logout" && request.method === "POST") {
        await requireAdmin(request, env, true);
        return jsonResponse(
          { ok: true },
          200,
          {
            ...cors,
            "Set-Cookie": `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
          },
        );
      }

      if (path === "/api/admin/overview" && request.method === "GET") {
        const { csrfToken } = await requireAdmin(request, env, false);
        const comments = await env.DB.prepare(
          `SELECT id, nickname, body, status, owner_reply AS ownerReply, flagged_count AS flaggedCount, created_at AS createdAt
           FROM comments ORDER BY created_at DESC LIMIT 100`,
        ).all();
        const reports = await env.DB.prepare(
          `SELECT reference_id AS referenceId, title, what_happened AS whatHappened, severity, app_version AS appVersion, status, created_at AS createdAt
           FROM reports ORDER BY created_at DESC LIMIT 100`,
        ).all();
        const knownIssues = await env.DB.prepare(
          `SELECT id, title, status, affected_versions AS affectedVersions, fixed_in AS fixedIn
           FROM known_issues ORDER BY updated_at DESC LIMIT 50`,
        ).all();
        return jsonResponse(
          {
            csrfToken,
            comments: comments.results || [],
            reports: reports.results || [],
            knownIssues: knownIssues.results || [],
          },
          200,
          cors,
        );
      }

      const adminCommentMatch = path.match(/^\/api\/admin\/comments\/(\d+)$/);
      if (adminCommentMatch) {
        await requireAdmin(request, env, true);
        const id = Number(adminCommentMatch[1]);
        if (request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id).run();
          return jsonResponse({ ok: true }, 200, cors);
        }
        if (request.method === "PATCH") {
          const body = await readJsonBody(request, 2048);
          const status = String(body.status || "approved");
          if (!["pending", "approved", "rejected"].includes(status)) {
            return jsonResponse({ error: "Invalid status." }, 400, cors);
          }
          const reply = body.ownerReply !== undefined ? String(body.ownerReply || "").trim().slice(0, 500) : null;
          if (reply !== null) {
            await env.DB.prepare(
              "UPDATE comments SET status = ?, owner_reply = ?, updated_at = ? WHERE id = ?",
            )
              .bind(status, reply || null, Date.now(), id)
              .run();
          } else {
            await env.DB.prepare("UPDATE comments SET status = ?, updated_at = ? WHERE id = ?")
              .bind(status, Date.now(), id)
              .run();
          }
          return jsonResponse({ ok: true }, 200, cors);
        }
      }

      const adminReportMatch = path.match(/^\/api\/admin\/reports\/([A-Z0-9-]+)$/);
      if (adminReportMatch && request.method === "PATCH") {
        await requireAdmin(request, env, true);
        const refId = adminReportMatch[1];
        const body = await readJsonBody(request, 1024);
        const status = String(body.status || "");
        if (!["open", "triaged", "closed"].includes(status)) {
          return jsonResponse({ error: "Invalid report status." }, 400, cors);
        }
        const closedAt = status === "closed" ? Date.now() : null;
        await env.DB.prepare("UPDATE reports SET status = ?, closed_at = ? WHERE reference_id = ?")
          .bind(status, closedAt, refId)
          .run();
        return jsonResponse({ ok: true }, 200, cors);
      }

      if (path === "/api/admin/known-issues" && request.method === "POST") {
        await requireAdmin(request, env, true);
        const body = await readJsonBody(request, 2048);
        const title = String(body.title || "").trim().slice(0, 120);
        const status = String(body.status || "investigating");
        const affected = String(body.affectedVersions || "").trim().slice(0, 64);
        const fixedIn = String(body.fixedIn || "").trim().slice(0, 64) || null;
        if (!title || !affected || !["investigating", "confirmed", "fixed"].includes(status)) {
          return jsonResponse({ error: "Invalid known issue." }, 400, cors);
        }
        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO known_issues (title, status, affected_versions, fixed_in, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
          .bind(title, status, affected, fixedIn, now, now)
          .run();
        return jsonResponse({ ok: true }, 201, cors);
      }

      const adminIssueDelMatch = path.match(/^\/api\/admin\/known-issues\/(\d+)$/);
      if (adminIssueDelMatch && request.method === "DELETE") {
        await requireAdmin(request, env, true);
        await env.DB.prepare("DELETE FROM known_issues WHERE id = ?")
          .bind(Number(adminIssueDelMatch[1]))
          .run();
        return jsonResponse({ ok: true }, 200, cors);
      }

      if (path === "/api/admin/export" && request.method === "GET") {
        await requireAdmin(request, env, false);
        const comments = await env.DB.prepare("SELECT * FROM comments ORDER BY created_at DESC").all();
        const reports = await env.DB.prepare("SELECT * FROM reports ORDER BY created_at DESC").all();
        const knownIssues = await env.DB.prepare("SELECT * FROM known_issues ORDER BY updated_at DESC").all();
        return jsonResponse(
          {
            exportedAt: new Date().toISOString(),
            comments: comments.results || [],
            reports: reports.results || [],
            knownIssues: knownIssues.results || [],
          },
          200,
          {
            ...cors,
            "Content-Disposition": 'attachment; filename="focuslock-moderation-export.json"',
          },
        );
      }

      return jsonResponse({ error: "Not found." }, 404, cors);
    } catch (err) {
      if (err instanceof HttpError) {
        return jsonResponse({ error: err.message }, err.status, cors);
      }
      return jsonResponse({ error: "Internal server error." }, 500, cors);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const now = Date.now();
    await env.DB.prepare("DELETE FROM rate_limits WHERE created_at < ?").bind(now - 7 * DAY_MS).run();
    await env.DB.prepare("DELETE FROM comments WHERE status = 'rejected' AND updated_at < ?")
      .bind(now - 30 * DAY_MS)
      .run();
    await env.DB.prepare(
      "DELETE FROM reports WHERE status = 'closed' AND closed_at IS NOT NULL AND closed_at < ?",
    )
      .bind(now - 90 * DAY_MS)
      .run();
  },
};
