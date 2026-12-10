import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";

import { loadForexView } from "./forex-view-loader";
import { ForexRepository } from "./forex-repository";
import type { ForexHourlyBar } from "./forex-types";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<{ id: string }> {
  const email = `fetha-forex-view-loader-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex View Loader Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning({ id: user.id });
  if (!row) throw new Error("failed to insert test user");
  return row;
}

function bar(time: string, close: string): ForexHourlyBar {
  return {
    time,
    mid: { open: close, high: close, low: close, close } as ForexHourlyBar["mid"],
    bid: null,
    ask: null,
    volume: null,
  };
}

const UNTIL = new Date("2026-12-02T22:00:00Z");

describe("loadForexView", () => {
  it("loads only the user's own bars, never another user's", async () => {
    const db = getDb();
    const userA = await newUser("a");
    const userB = await newUser("b");

    await new ForexRepository(db, userB).upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T21:00:00.000Z", "1.20000"),
    ]);
    await new ForexRepository(db, userA).upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T21:00:00.000Z", "1.10000"),
    ]);

    const view = await loadForexView({
      repository: new ForexRepository(db, userA),
      source: "twelve_data",
      pair: "EURUSD",
      timeframe: "60m",
      accountCurrency: "USD",
      userPairs: ["EURUSD"],
      until: UNTIL,
    });

    const eurusd = view.candles.filter((candle) => candle.ticker === "EURUSD");
    expect(eurusd).toHaveLength(1);
    expect(eurusd[0]?.close).toBe("1.10000");
  });

  it("includes a conversion candidate that is in the user's pair list", async () => {
    const db = getDb();
    const userA = await newUser("candidate-in-list");
    const repository = new ForexRepository(db, userA);
    await repository.upsertHourlyBars("twelve_data", "EURJPY", [
      bar("2026-12-02T21:00:00.000Z", "162.000"),
    ]);
    await repository.upsertHourlyBars("twelve_data", "USDJPY", [
      bar("2026-12-02T21:00:00.000Z", "150.000"),
    ]);

    const view = await loadForexView({
      repository,
      source: "twelve_data",
      pair: "EURJPY",
      timeframe: "60m",
      accountCurrency: "USD",
      userPairs: ["EURJPY", "USDJPY"],
      until: UNTIL,
    });

    expect(new Set(view.candles.map((candle) => candle.ticker))).toEqual(
      new Set(["EURJPY", "USDJPY"]),
    );
  });

  it("omits a conversion candidate that is not in the user's pair list", async () => {
    const db = getDb();
    const userA = await newUser("candidate-out-of-list");
    const repository = new ForexRepository(db, userA);
    await repository.upsertHourlyBars("twelve_data", "EURJPY", [
      bar("2026-12-02T21:00:00.000Z", "162.000"),
    ]);
    // USDJPY has bars in the cache, but the user never added it to their pair list.
    await repository.upsertHourlyBars("twelve_data", "USDJPY", [
      bar("2026-12-02T21:00:00.000Z", "150.000"),
    ]);

    const view = await loadForexView({
      repository,
      source: "twelve_data",
      pair: "EURJPY",
      timeframe: "60m",
      accountCurrency: "USD",
      userPairs: ["EURJPY"],
      until: UNTIL,
    });

    expect(new Set(view.candles.map((candle) => candle.ticker))).toEqual(new Set(["EURJPY"]));
  });
});
