const URL_REGEX = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|dev|in|co|xyz|app|me)\b)/i;
const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_REGEX = /(?:\+\d[\d\s\-().]{6,}\d|\b\d{3}[\s\-.)]\d{3}[\s\-.]\d{4}\b|\b\d{10,12}\b)/;
const PATH_REGEX = /(?:\/(?:data|storage|sdcard|Users|home)\/|[A-Za-z]:\\|\\\\Users\\\\)/i;
const BLOCKED_WORDS = ["viagra", "casino", "crypto giveaway", "porn", "sexchat"];

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://api.github.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "X-Frame-Options": "DENY",
};

export function containsUrl(text: string): boolean {
  return URL_REGEX.test(text);
}

export function containsBlockedWord(text: string): boolean {
  const lower = text.toLowerCase();
  return BLOCKED_WORDS.some((w) => lower.includes(w));
}

export interface SanitizedDiagnostics {
  schema: number;
  appVersion: string;
  deviceModel: string;
  androidVersion: string;
  reportCount: number;
  reports: Array<{
    type: string;
    severity: string;
    component: string;
    count: number;
    lastSeenEpochMs: number;
  }>;
}

export function validateAndSanitizeDiagnostics(raw: unknown): SanitizedDiagnostics {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Diagnostics must be a JSON object.");
  }
  const serialized = JSON.stringify(raw);
  if (serialized.length > 200 * 1024) {
    throw new Error("Diagnostics JSON exceeds 200 KB.");
  }
  const obj = raw as Record<string, unknown>;
  const schema = Number(obj.schema ?? obj.schemaVersion);
  if (schema !== 1 && schema !== 2) {
    throw new Error("Diagnostics schema must be version 1 or 2.");
  }

  const rawReports = Array.isArray(obj.reports) ? obj.reports : [];
  const safeReports = rawReports.slice(0, 25).map((entry) => {
    const r = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return {
      type: String(r.type ?? r.kind ?? "UNKNOWN").slice(0, 40),
      severity: String(r.severity ?? "INFO").slice(0, 16),
      component: String(r.component ?? "app").slice(0, 40),
      count: Math.max(0, Math.min(10000, Number(r.count ?? 1) || 1)),
      lastSeenEpochMs: Math.max(0, Number(r.lastSeenEpochMs ?? r.lastSeen ?? 0) || 0),
    };
  });

  const sanitized: SanitizedDiagnostics = {
    schema,
    appVersion: String(obj.appVersionName ?? obj.appVersion ?? "unknown").slice(0, 32),
    deviceModel: String(obj.deviceModel ?? obj.device ?? "unknown").slice(0, 64),
    androidVersion: String(obj.androidRelease ?? obj.androidVersion ?? "unknown").slice(0, 32),
    reportCount: rawReports.length,
    reports: safeReports,
  };

  const stringsToInspect = [
    sanitized.appVersion,
    sanitized.deviceModel,
    sanitized.androidVersion,
    ...sanitized.reports.flatMap((r) => [r.type, r.severity, r.component]),
  ];
  for (const s of stringsToInspect) {
    if (EMAIL_REGEX.test(s) || PHONE_REGEX.test(s) || URL_REGEX.test(s) || PATH_REGEX.test(s)) {
      throw new Error("Diagnostics JSON rejected: contains email, phone number, URL, or file path.");
    }
  }
  return sanitized;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function constantTimeTokenEqual(a: string, b: string): Promise<boolean> {
  const ha = await sha256Hex(a);
  const hb = await sha256Hex(b);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) {
    diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  }
  return diff === 0 && a.length > 0 && b.length > 0;
}

export async function signSessionPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const sigHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${payload}.${sigHex}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<{ valid: boolean; csrfToken?: string }> {
  const lastDot = token.lastIndexOf(".");
  if (lastDot <= 0) return { valid: false };
  const payload = token.slice(0, lastDot);
  const expected = await signSessionPayload(payload, secret);
  if (!(await constantTimeTokenEqual(token, expected))) return { valid: false };
  const parts = payload.split(":");
  if (parts.length !== 2) return { valid: false };
  const expMs = Number(parts[0]);
  if (!Number.isFinite(expMs) || expMs <= nowMs) return { valid: false };
  return { valid: true, csrfToken: parts[1] };
}
