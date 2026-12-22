import { inArray } from "drizzle-orm";
import { tickerSchema } from "@fetha/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import {
  businessDays,
  clockAfterCloseOf,
  openOf,
  seedBackdatedMarket,
  type BackdatedMarket,
} from "@/db/test/backdated-market";
import { randomUnderlying } from "@/db/test/paper-market";
import { optionSeriesStrikes } from "@/modules/market-data/schema";

import { seedE2ERollPair } from "./roll-pair-e2e";

const START = "1983-03-01";
const DAYS = businessDays(START, 60);
const ANCHOR = 5;
const NEAR_EXPIRY = "1983-04-15";
const NEXT_EXPIRY = "1983-05-20";

let market: BackdatedMarket | null = null;
let seededTickers: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  if (seededTickers.length > 0) {
    await getDb()
      .delete(optionSeriesStrikes)
      .where(inArray(optionSeriesStrikes.ticker, seededTickers));
  }
  seededTickers = [];
  await market?.cleanup();
  market = null;
});

describe("seedE2ERollPair", () => {
  it("picks the next series by the held series' current strike, not the one before a dividend", async () => {
    vi.stubEnv("E2E_SECRET", "test-secret");
    const db = getDb();
    const underlying = randomUnderlying("R");
    const root = underlying.slice(0, 4);
    const near = `${root}D40`;
    const nextSameStrike = `${root}E40`;
    const nextHigherStrike = `${root}E38`;
    seededTickers = [near, nextSameStrike, nextHigherStrike];

    const option = (ticker: string, strike: string, expiry: string, close: string) => ({
      ticker,
      right: "call" as const,
      strike,
      expiryIndex: DAYS.indexOf(expiry),
      closes: new Map([[ANCHOR, close]]),
    });
    market = await seedBackdatedMarket(db, {
      start: START,
      underlying,
      closes: DAYS.map((_, index) => (index <= ANCHOR ? "40.000000" : null)),
      options: [
        option(near, "36.48000000", NEAR_EXPIRY, "4.510000"),
        option(nextHigherStrike, "37.48000000", NEXT_EXPIRY, "4.400000"),
        option(nextSameStrike, "36.48000000", NEXT_EXPIRY, "4.990000"),
      ],
    });
    // The strikes PETRA40, PETRB386 and PETRB400 had before and after PETR4's late 2026 dividends.
    const epochs = [
      { ticker: near, expiry: NEAR_EXPIRY, before: "37.69", after: "36.48" },
      { ticker: nextHigherStrike, expiry: NEXT_EXPIRY, before: "38.69", after: "37.48" },
      { ticker: nextSameStrike, expiry: NEXT_EXPIRY, before: "37.69", after: "36.48" },
    ];
    await db.delete(optionSeriesStrikes).where(inArray(optionSeriesStrikes.ticker, seededTickers));
    await db.insert(optionSeriesStrikes).values(
      epochs.flatMap(({ ticker, expiry, before, after }) => [
        { ticker, expiry, right: "call", strike: before, asOf: openOf(DAYS[0] ?? "") },
        { ticker, expiry, right: "call", strike: after, asOf: openOf(DAYS[3] ?? "") },
      ]),
    );
    clockAfterCloseOf(DAYS[ANCHOR] ?? "");

    const result = await seedE2ERollPair(db, tickerSchema.parse(underlying));

    expect(result).toMatchObject({
      ok: true,
      pair: { ticker: near, strike: "36.48000000", nextTicker: nextSameStrike },
    });
  });
});
