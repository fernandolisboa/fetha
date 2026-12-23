import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { exchangeRateContext } from "../schema";
import {
  latestUsOvernightRate,
  realDollarIndex,
  upsertExchangeRateContext,
  type ExchangeRateContextPoint,
} from "./exchange-rate-context-repository";

async function cleanup(): Promise<void> {
  await getDb().delete(exchangeRateContext);
}

beforeEach(cleanup);
afterEach(cleanup);

function point(
  series: ExchangeRateContextPoint["series"],
  date: string,
  value: string,
): ExchangeRateContextPoint {
  return { series, date: sessionDateSchema.parse(date), value: decimalStringSchema.parse(value) };
}

async function recordedAt(date: string): Promise<number | undefined> {
  const [row] = await getDb()
    .select({ recordedAt: exchangeRateContext.recordedAt })
    .from(exchangeRateContext)
    .where(eq(exchangeRateContext.date, date));
  return row?.recordedAt.getTime();
}

describe("exchange rate context repository", () => {
  it("returns the real dollar index in month order, without the overnight rate", async () => {
    const db = getDb();
    await upsertExchangeRateContext(db, [
      point("usd_real_index", "2026-09-01", "130.47"),
      point("usd_real_index", "2026-08-01", "131.1"),
      point("us_overnight_rate", "2026-12-22", "0.0414"),
    ]);

    expect(await realDollarIndex(db)).toEqual([
      { month: "2026-08-01", value: "131.10000000" },
      { month: "2026-09-01", value: "130.47000000" },
    ]);
  });

  it("returns the newest overnight rate on or before the date asked", async () => {
    const db = getDb();
    await upsertExchangeRateContext(db, [
      point("us_overnight_rate", "2026-12-18", "0.0439"),
      point("us_overnight_rate", "2026-12-22", "0.0414"),
      point("usd_real_index", "2026-12-01", "130"),
    ]);

    expect(await latestUsOvernightRate(db, "2026-12-21")).toEqual({
      date: "2026-12-18",
      annualRate: "0.04390000",
    });
    expect(await latestUsOvernightRate(db, "2026-12-22")).toEqual({
      date: "2026-12-22",
      annualRate: "0.04140000",
    });
    expect(await latestUsOvernightRate(db, "2026-12-17")).toBeUndefined();
  });

  it("counts and re-stamps a revised point only", async () => {
    const db = getDb();
    const first = point("usd_real_index", "2026-08-01", "131.1");
    const last = point("usd_real_index", "2026-09-01", "130.47");
    expect(await upsertExchangeRateContext(db, [first, last])).toBe(2);
    const unchanged = await recordedAt("2026-08-01");
    const revised = await recordedAt("2026-09-01");

    expect(
      await upsertExchangeRateContext(db, [
        first,
        { ...last, value: decimalStringSchema.parse("129.9") },
      ]),
    ).toBe(1);

    expect(await recordedAt("2026-08-01")).toBe(unchanged);
    expect(await recordedAt("2026-09-01")).toBeGreaterThan(revised ?? Infinity);
    expect((await realDollarIndex(db)).at(-1)?.value).toBe("129.90000000");
  });

  it("refuses a series outside the list", async () => {
    await expect(
      upsertExchangeRateContext(getDb(), [
        point("eur_real_index" as "usd_real_index", "2026-09-01", "1"),
      ]),
    ).rejects.toThrow();
  });
});
