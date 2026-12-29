import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { tickerSchema, type Ticker } from "@fetha/contracts";
import type { AssetReading } from "@fetha/engine";

import { getDb } from "@/db/client";
import {
  cleanRadarFixture,
  clearRadar,
  SCAN_INDEX,
  SCAN_SESSION,
  seedRadarFixture,
  SESSIONS,
  type Scenario,
} from "@/db/test/radar-fixture";
import { recipes } from "@/modules/strategies";

import { radarStatusSource, saveRead } from "./radar-repository";
import { scanRadar } from "./scan";
import { radarReadings } from "./schema";

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

const { getRadarStanding, getTodaySuggestions } = await import("./queries");

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 3).toUpperCase();
const ticker = (prefix: string): Ticker => tickerSchema.parse(`${prefix}${suffix}3`);

const UP_LOW_IV: Scenario = {
  ticker: ticker("ZSU"),
  close: (index) => 10 * (1 + 0.0015 * index) + 0.15 * Math.sin(index * 0.9),
  iv: (index) => 0.5 - 0.002 * index,
  optionsTradeOn: () => true,
  ivPointOn: () => true,
};
// Liquid and with tonight's IV point, but with no history for any recipe to read.
const NO_HISTORY: Scenario = {
  ...UP_LOW_IV,
  ticker: ticker("ZSB"),
  candleOn: (index) => index === SCAN_INDEX,
  ivPointOn: (index) => index === SCAN_INDEX,
};

beforeAll(async () => {
  await seedRadarFixture([UP_LOW_IV, NO_HISTORY]);
}, 180_000);

afterEach(async () => {
  vi.useRealTimers();
  await clearRadar();
});

afterAll(async () => {
  await cleanRadarFixture();
});

function setNowAfter(index: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(
    new Date(Date.parse(`${SESSIONS[index] ?? ""}T20:00:00.000Z`) + 19 * 60 * 60 * 1000),
  );
}

async function scan() {
  return scanRadar(getDb(), { session: SCAN_SESSION, ivIndexComputed: true });
}

async function seedUnread() {
  let clockReads = 0;
  await scanRadar(getDb(), {
    session: SCAN_SESSION,
    ivIndexComputed: true,
    deadlineAt: 1,
    now: () => (clockReads++ === 0 ? 0 : 1),
  });
}

function readWithout(underlying: Ticker) {
  return saveRead(getDb(), {
    underlying,
    session: SCAN_SESSION,
    asOf: new Date(`${SCAN_SESSION}T20:00:00.000Z`),
    reading: {} as AssetReading,
    matches: [],
    checks: { checked: 4, notEvaluable: ["x"], unpriced: [] },
  });
}

describe("the radar's status (docs/adr/0108)", () => {
  it("could not check a close where no recipe was evaluable", async () => {
    await clearRadar();
    await scan();
    await getDb().delete(radarReadings).where(eq(radarReadings.underlying, UP_LOW_IV.ticker));

    const source = await radarStatusSource(getDb());
    expect(source.read?.rows).toEqual([
      {
        read: true,
        matched: false,
        checks: { checked: 0, notEvaluable: recipes.map((recipe) => recipe.id), unpriced: [] },
      },
    ]);
    setNowAfter(SCAN_INDEX);
    expect((await getTodaySuggestions()).kind).toBe("none");
    expect((await getRadarStanding()).status).toEqual({
      kind: "not_checked",
      session: SCAN_SESSION,
      reason: "no_data",
      pending: 0,
    });
  }, 120_000);

  it("could not check a close that was seeded and never read", async () => {
    await seedUnread();

    setNowAfter(SCAN_INDEX);
    expect(await getTodaySuggestions()).toEqual({
      kind: "none",
      status: { kind: "not_checked", session: SCAN_SESSION, reason: "unread" },
    });
  }, 120_000);

  it("is late with no session when a seeded close was never read and newer ones went by", async () => {
    await seedUnread();

    setNowAfter(SCAN_INDEX + 2);
    expect((await getRadarStanding()).status).toEqual({
      kind: "late",
      session: null,
      overdueSessions: 3,
    });
  }, 120_000);

  it("says nothing was found after a clean read, and late once closes go unread", async () => {
    await seedUnread();
    await readWithout(UP_LOW_IV.ticker);

    setNowAfter(SCAN_INDEX);
    expect(await getTodaySuggestions()).toEqual({
      kind: "none",
      status: {
        kind: "nothing_found",
        session: SCAN_SESSION,
        checked: 4,
        notEvaluable: 1,
        pending: 1,
      },
    });

    setNowAfter(SCAN_INDEX + 2);
    expect(await getTodaySuggestions()).toEqual({
      kind: "none",
      status: { kind: "late", session: SCAN_SESSION, overdueSessions: 2 },
    });
  }, 120_000);

  it("reads checks that are missing or invalid as unknown", async () => {
    await seedUnread();
    await readWithout(UP_LOW_IV.ticker);
    await readWithout(NO_HISTORY.ticker);
    await getDb()
      .update(radarReadings)
      .set({ checks: { checked: -1 } as never })
      .where(eq(radarReadings.underlying, UP_LOW_IV.ticker));
    await getDb()
      .update(radarReadings)
      .set({ checks: null })
      .where(eq(radarReadings.underlying, NO_HISTORY.ticker));

    const source = await radarStatusSource(getDb());
    expect(source.read?.rows.map((row) => row.checks)).toEqual([null, null]);
  }, 120_000);

  it("stores what a normal scan checked and still shows its suggestions", async () => {
    await scan();

    const source = await radarStatusSource(getDb());
    // Rows come ordered by ticker: the one with no history, then the one with all of it.
    const [bare, full] = source.read?.rows ?? [];
    expect(bare).toMatchObject({ matched: false, checks: { checked: 0 } });
    expect(full).toMatchObject({ matched: true, checks: { notEvaluable: [], unpriced: [] } });
    expect(full?.checks?.checked).toBe(recipes.length);
    setNowAfter(SCAN_INDEX);
    const today = await getTodaySuggestions();
    expect(today).toMatchObject({ kind: "open", session: SCAN_SESSION, overdueSessions: 0 });
  }, 120_000);
});
