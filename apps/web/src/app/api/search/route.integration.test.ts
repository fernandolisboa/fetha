import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.REGISTRATION_MODE = "open";

let currentHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(currentHeaders) }));

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { openVerificationLink } from "@/modules/auth/registration-test-support";
import { user } from "@/modules/auth/schema";
import { signUp } from "@/modules/auth/service";
import { testRequestHeaders, uniqueTestIp } from "@/modules/auth/test-support";
import { strategies } from "@/modules/strategies/schema";

import { GET } from "./route";

const createdEmails: string[] = [];

beforeEach(() => {
  currentHeaders = new Headers();
});

afterEach(async () => {
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

async function signedInUser(): Promise<string> {
  const email = `fetha-search-route-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const outcome = await signUp(
    { name: "Busca", email, termsAccepted: true, privacyAccepted: true },
    testRequestHeaders(uniqueTestIp()),
  );
  if (outcome.status !== "ok") throw new Error(`sign-up failed: ${outcome.status}`);
  currentHeaders = await openVerificationLink(email);
  const [row] = await getDb().select({ id: user.id }).from(user).where(eq(user.email, email));
  if (!row) throw new Error("no user");
  return row.id;
}

async function strategyOf(userId: string, name: string): Promise<void> {
  await getDb().insert(strategies).values({ userId, name });
}

function search(query: string, headers: Record<string, string> = {}): Promise<Response> {
  return GET(
    new Request(`http://localhost:3000/api/search?q=${encodeURIComponent(query)}`, { headers }),
  );
}

const empty = { status: "ok", results: [] };

describe("GET /api/search", () => {
  it("refuses a caller without a session or from another site", async () => {
    expect((await search("PETR")).status).toBe(401);
    await signedInUser();
    expect((await search("PETR", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("answers only the caller's own strategies", async () => {
    const run = crypto.randomUUID().slice(0, 8);
    await strategyOf(await signedInUser(), `Alheia ${run}`);
    await strategyOf(await signedInUser(), `Minha ${run}`);

    const response = await search(run);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({
      strategies: { status: "ok", results: [{ name: `Minha ${run}` }] },
    });
  });

  it("gives nothing for an invalid query", async () => {
    await signedInUser();
    await expect((await search("")).json()).resolves.toEqual({
      instruments: empty,
      optionSeries: empty,
      strategies: empty,
    });
  });

  it("stops each search at its account rate limit", async () => {
    await signedInUser();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await search("ZZZZ");
    }
    const limited = { status: "error", error: "rate_limited" };
    await expect((await search("ZZZZ")).json()).resolves.toEqual({
      instruments: limited,
      optionSeries: limited,
      strategies: limited,
    });
  });
});
