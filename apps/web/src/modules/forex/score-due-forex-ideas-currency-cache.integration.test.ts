import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { buildFixtureIdea, fixtureD1Slot, fixtureDayBars } from "./forex-idea-test-support";
import { ForexIdeasRepository, type NewForexIdea } from "./forex-ideas-repository";
import { ForexRepository } from "./forex-repository";
import { scoreDueForexIdeas } from "./score-due-forex-ideas";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";

const MONDAY = fixtureD1Slot("2026-01-05");
const TUESDAY = fixtureD1Slot("2026-01-06");
const WEDNESDAY = fixtureD1Slot("2026-01-07");

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-score-due-currency-cache-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Currency Cache Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

// docs/adr/0090 section 9: the view cache key must hold account currency too, since two open
// ideas on the same pair and timeframe can carry different stored account currencies (the user
// changed theirs between clicks) and each needs its own conversion candles.
describe("scoreDueForexIdeas view cache with differing account currencies", () => {
  it("scores both an EURUSD/USD idea and an EURUSD/GBP idea on the same pair and timeframe", async () => {
    const db = getDb();
    const owner = await newUser("mixed-currency");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    await repository.setPairs(["EURUSD", "GBPUSD"]);

    // `openIdeas()` orders newest first: the GBP idea is stored first (older `createdAt`), so
    // the USD idea — needing no conversion candles — is processed first and caches its view;
    // the GBP idea is processed second, the order that exposes a cache key missing the account
    // currency (it would reuse the USD idea's incomplete view instead of loading its own).
    const gbpBase = await buildFixtureIdea({ strategyId: "fixture-gbp" });
    const gbpFixture: NewForexIdea = {
      ...gbpBase,
      settings: { ...gbpBase.settings, account: { currency: "GBP" } },
    };
    const gbpStored = await ideasRepository.storeIfNew(gbpFixture);
    if (gbpStored.status !== "stored") throw new Error("expected stored");

    const usdFixture = await buildFixtureIdea({ strategyId: "fixture-usd" });
    const usdStored = await ideasRepository.storeIfNew(usdFixture);
    if (usdStored.status !== "stored") throw new Error("expected stored");

    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...fixtureDayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
      ...fixtureDayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
      // Wednesday opens at Tuesday's close and gaps through the 50-pip stop.
      ...fixtureDayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
    ]);
    await repository.upsertHourlyBars("twelve_data", "GBPUSD", [
      ...fixtureDayBars(MONDAY, ["1.25", "1.25", "1.25", "1.25"]),
      ...fixtureDayBars(TUESDAY, ["1.25", "1.25", "1.25", "1.25"]),
      ...fixtureDayBars(WEDNESDAY, ["1.25", "1.25", "1.25", "1.25"]),
    ]);

    const scored = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });

    expect(scored).toHaveLength(2);
    for (const entry of scored) {
      expect(entry.result.kind).toBe("closed");
    }
  });
});
