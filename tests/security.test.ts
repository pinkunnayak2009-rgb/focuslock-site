import { describe, expect, it } from "vitest";
import {
  constantTimeTokenEqual,
  containsBlockedWord,
  containsUrl,
  signSessionPayload,
  validateAndSanitizeDiagnostics,
  verifySessionToken,
} from "../src/security";

describe("security helpers", () => {
  it("detects URLs and blocked words", () => {
    expect(containsUrl("Check https://evil.com now")).toBe(true);
    expect(containsUrl("visit example.org")).toBe(true);
    expect(containsUrl("Great focus timer, works offline.")).toBe(false);
    expect(containsBlockedWord("free crypto giveaway")).toBe(true);
    expect(containsBlockedWord("quiet analog dial")).toBe(false);
  });

  it("sanitizes valid diagnostics v1/v2 and drops unknown fields", () => {
    const out = validateAndSanitizeDiagnostics({
      schema: 2,
      appVersionName: "1.0.0",
      deviceModel: "Pixel 10 Pro XL",
      androidRelease: "16",
      extraSecretField: "should-be-dropped",
      reports: [
        {
          type: "EXIT_REASON",
          severity: "INFO",
          component: "FocusMonitorService",
          count: 1,
          lastSeenEpochMs: 1700000000000,
          stackTrace: "dropped",
        },
      ],
    });
    expect(out.schema).toBe(2);
    expect(out.reportCount).toBe(1);
    expect((out as unknown as Record<string, unknown>).extraSecretField).toBeUndefined();
    expect((out.reports[0] as unknown as Record<string, unknown>).stackTrace).toBeUndefined();
  });

  it("rejects diagnostics containing emails, phones, URLs, paths, wrong schema, or >200KB", () => {
    expect(() =>
      validateAndSanitizeDiagnostics({ schema: 99, reports: [] }),
    ).toThrow(/schema/i);

    expect(() =>
      validateAndSanitizeDiagnostics({ schema: 2, deviceModel: "user@example.com", reports: [] }),
    ).toThrow(/email/i);

    expect(() =>
      validateAndSanitizeDiagnostics({ schema: 2, deviceModel: "+91 9876543210", reports: [] }),
    ).toThrow(/phone/i);

    expect(() =>
      validateAndSanitizeDiagnostics({ schema: 2, deviceModel: "/data/user/0/app", reports: [] }),
    ).toThrow(/path/i);

    expect(() =>
      validateAndSanitizeDiagnostics({ schema: 2, deviceModel: "a".repeat(205 * 1024), reports: [] }),
    ).toThrow(/200 KB/i);
  });

  it("verifies constant-time equality and signed session tokens", async () => {
    expect(await constantTimeTokenEqual("abc123", "abc123")).toBe(true);
    expect(await constantTimeTokenEqual("abc123", "abc124")).toBe(false);
    expect(await constantTimeTokenEqual("", "")).toBe(false);

    const secret = "test-session-secret";
    const signed = await signSessionPayload(`${Date.now() + 60_000}:csrf123`, secret);
    const ok = await verifySessionToken(signed, secret);
    expect(ok.valid).toBe(true);
    expect(ok.csrfToken).toBe("csrf123");

    const expired = await signSessionPayload(`${Date.now() - 1000}:csrf123`, secret);
    expect((await verifySessionToken(expired, secret)).valid).toBe(false);
  });
});
