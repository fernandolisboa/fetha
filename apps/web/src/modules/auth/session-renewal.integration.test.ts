import { desc, eq } from "drizzle-orm";
import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => {
  const cookies = new Map<string, { value: string; expiresAt: number }>();
  const set = (name: string, value: string, options?: { maxAge?: number }): void => {
    const maxAge = options?.maxAge ?? Number.POSITIVE_INFINITY;
    if (maxAge <= 0) {
      cookies.delete(name);
      return;
    }
    cookies.set(name, { value, expiresAt: Date.now() + maxAge * 1000 });
  };
  const header = (): string =>
    [...cookies]
      .filter(([, cookie]) => cookie.expiresAt > Date.now())
      .map(([name, cookie]) => `${name}=${encodeURIComponent(cookie.value)}`)
      .join("; ");
  return { cookies, set, header };
});

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ set: jar.set }),
  headers: () => Promise.resolve(new Headers({ cookie: jar.header() })),
}));

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";

import { authRouteHandlers } from "./auth";
import { registerVerifiedUser } from "./registration-test-support";
import { session, user } from "./schema";
import { signIn, signInMagicLink } from "./service";
import { getSession } from "./session";
import { createSessionRenewal } from "./session-renewal";
import { testRequestHeaders, uniqueTestIp } from "./test-support";

process.env.REGISTRATION_MODE = "open";

const DAY_MS = 24 * 60 * 60 * 1000;
const createdEmails: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  jar.cookies.clear();
});

afterEach(async () => {
  vi.useRealTimers();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

function later(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

async function signedInUser(): Promise<string> {
  const email = `fetha-auth-renewal-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const password = "correct-horse-battery";
  await registerVerifiedUser({ name: "Renewal", email, password }, testRequestHeaders());
  jar.cookies.clear();
  const outcome = await signIn({ email, password }, testRequestHeaders());
  expect(outcome.status).toBe("ok");
  return email;
}

const renewThroughTheRoute = createSessionRenewal(async (url, init) => {
  const response = await authRouteHandlers.GET(
    new Request(new URL(url, process.env.BETTER_AUTH_URL), {
      ...init,
      headers: { cookie: jar.header(), "x-forwarded-for": uniqueTestIp() },
    }),
  );
  parseSetCookieHeader(response.headers.get("set-cookie") ?? "").forEach((attributes, name) => {
    jar.set(name, attributes.value, toCookieOptions(attributes));
  });
  return response;
});

// The frozen clock gives the registration's session and the sign-in's the same `created_at`, so
// only the expiry tells the one in use apart.
async function sessionExpiry(email: string): Promise<number> {
  const [row] = await getDb()
    .select({ expiresAt: session.expiresAt })
    .from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .where(eq(user.email, email))
    .orderBy(desc(session.expiresAt))
    .limit(1);
  if (!row) {
    throw new Error("the signed-in user has no session row");
  }
  return row.expiresAt.getTime();
}

describe("a rolling session", () => {
  it("is never moved by a page read alone", async () => {
    const email = await signedInUser();
    const before = await sessionExpiry(email);

    later(3 * DAY_MS);

    await expect(getSession()).resolves.toMatchObject({ email });
    expect(await sessionExpiry(email)).toBe(before);
  });

  it("outlives its 7 days while used daily and ends after 7 days without use", async () => {
    const email = await signedInUser();

    for (let day = 1; day <= 30; day += 1) {
      later(DAY_MS);
      await expect(getSession(), `day ${String(day)}`).resolves.toMatchObject({ email });
      await renewThroughTheRoute();
    }
    expect(await sessionExpiry(email)).toBeGreaterThan(Date.now() + 6 * DAY_MS);
    const lastCookie = jar.header();

    later(7 * DAY_MS + 60_000);

    expect(jar.header()).toBe("");
    await expect(getSession()).resolves.toBeNull();
    const replayed = await authRouteHandlers.GET(
      new Request(new URL("/api/auth/get-session", process.env.BETTER_AUTH_URL), {
        headers: { cookie: lastCookie, "x-forwarded-for": uniqueTestIp() },
      }),
    );
    await expect(replayed.json()).resolves.toBeNull();
  });

  it("accepts the return path as the magic link's callback", async () => {
    const email = await signedInUser();

    const outcome = await signInMagicLink(
      { email, callbackURL: "/estrategias/comparar?run=a&run=b%20c" },
      testRequestHeaders(),
    );

    expect(outcome.status).toBe("ok");
  });
});
