import { describe, expect, it, vi } from "vitest";

vi.mock("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: vi.fn(() => "fake-drizzle-adapter"),
}));

import { drizzleAdapter } from "better-auth/adapters/drizzle";

import type { Database } from "@/db/client";

import { FakeMailer } from "./email/fake-mailer";
import { buildAuthOptions, buildUserCreateOverrides, clearTermsOnVerifiedFlip } from "./options";
import { SESSION_EXPIRES_IN_DAYS } from "./session-lifetime";
import { CURRENT_TERMS_VERSION } from "./terms";

describe("buildUserCreateOverrides", () => {
  it("stamps the current terms version and acceptance timestamp on every user creation", () => {
    const acceptedAt = new Date("2026-09-09T12:00:00.000Z");
    const overrides = buildUserCreateOverrides({ email: "New.User@Example.com" }, acceptedAt);

    expect(overrides).toEqual({
      termsVersion: CURRENT_TERMS_VERSION,
      termsAcceptedAt: acceptedAt,
      email: "new.user@example.com",
    });
  });

  it("never omits termsVersion, so the merged create data can never produce a null column", () => {
    const overrides = buildUserCreateOverrides({ email: "a@example.com" });
    expect(overrides.termsVersion).toBe(CURRENT_TERMS_VERSION);
    expect(overrides.termsAcceptedAt).toBeInstanceOf(Date);
  });
});

describe("clearTermsOnVerifiedFlip", () => {
  it("clears terms fields on the verify-email path when emailVerified flips true", () => {
    const result = clearTermsOnVerifiedFlip({ emailVerified: true }, "/verify-email");
    expect(result).toEqual({ emailVerified: true, termsVersion: null, termsAcceptedAt: null });
  });

  it("clears terms fields on the magic-link verify path when emailVerified flips true", () => {
    const result = clearTermsOnVerifiedFlip({ emailVerified: true }, "/magic-link/verify");
    expect(result).toEqual({ emailVerified: true, termsVersion: null, termsAcceptedAt: null });
  });

  it("leaves data untouched when emailVerified is not being set to true", () => {
    const data = { name: "Nova User" };
    expect(clearTermsOnVerifiedFlip(data, "/verify-email")).toBe(data);
    expect(clearTermsOnVerifiedFlip({ emailVerified: false }, "/verify-email")).toEqual({
      emailVerified: false,
    });
  });

  it("leaves data untouched on any path outside the two proof endpoints, even with emailVerified true", () => {
    const data = { emailVerified: true };
    expect(clearTermsOnVerifiedFlip(data, "/some-other-endpoint")).toBe(data);
    expect(clearTermsOnVerifiedFlip(data, undefined)).toBe(data);
  });
});

describe("buildAuthOptions", () => {
  it("ends a session after the lifetime the privacy policy states (#146)", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const options = buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());

    expect(options.session.expiresIn).toBe(SESSION_EXPIRES_IN_DAYS * 24 * 60 * 60);
  });

  it("enables the Drizzle adapter's transaction option, so user + account creation is atomic", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());

    expect(drizzleAdapter).toHaveBeenCalledWith(fakeDb, { provider: "pg", transaction: true });
  });

  it("enables the database-backed rate limiter by default, but lets a caller inject it off", () => {
    const fakeDb = {} as unknown as Database;
    const base = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const runtimeOptions = buildAuthOptions(fakeDb, base, new FakeMailer());
    expect(runtimeOptions.rateLimit.enabled).toBe(true);

    const disabledOptions = buildAuthOptions(fakeDb, base, new FakeMailer(), false);
    expect(disabledOptions.rateLimit.enabled).toBe(false);
  });

  it("stores rate limit counters in the database, keyed per auth endpoint", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const options = buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());

    expect(options.rateLimit.storage).toBe("database");
    expect(options.rateLimit.customRules?.["/sign-in/email"]).toEqual({ window: 10, max: 3 });
    expect(options.rateLimit.customRules?.["/sign-up/email"]).toEqual({ window: 10, max: 3 });
    expect(options.rateLimit.customRules?.["/request-password-reset"]).toEqual({
      window: 60,
      max: 3,
    });
    expect(options.rateLimit.customRules?.["/reset-password"]).toEqual({ window: 60, max: 5 });
    expect(options.rateLimit.customRules?.["/send-verification-email"]).toEqual({
      window: 60,
      max: 3,
    });
  });

  it("registers the magic-link plugin, sign-in only (never sign-up)", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const options = buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());
    const magicLinkPlugin = options.plugins.find(
      (plugin): plugin is typeof plugin & { options: { disableSignUp?: boolean } } =>
        plugin.id === "magic-link",
    );

    if (!magicLinkPlugin) {
      throw new Error("magic-link plugin not registered");
    }
    expect(magicLinkPlugin.options.disableSignUp).toBe(true);
  });

  it("revokes existing sessions when a password is reset", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const options = buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());

    expect(options.emailAndPassword.revokeSessionsOnPasswordReset).toBe(true);
  });

  it("resolves the client IP from Vercel's headers instead of a shared fallback bucket", () => {
    const fakeDb = {} as unknown as Database;
    const fakeEnv = { BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000" };

    const options = buildAuthOptions(fakeDb, fakeEnv, new FakeMailer());

    expect(options.advanced.ipAddress.ipAddressHeaders).toEqual(["x-real-ip", "x-forwarded-for"]);
  });
});
