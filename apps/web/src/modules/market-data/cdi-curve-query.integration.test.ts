import { and, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { cdiAnnualRatesForSessions } from "./cdi-curve-query";
import { upsertTradingSessions } from "./repositories/calendar-repository";
import { macroPoints, tradingSessions } from "./schema";

const SESSIONS = ["2094-03-01", "2094-03-02", "2094-03-03"];

afterEach(async () => {
  await getDb()
    .delete(macroPoints)
    .where(and(inArray(macroPoints.date, SESSIONS), inArray(macroPoints.series, ["cdi", "selic"])));
  await getDb().delete(tradingSessions).where(inArray(tradingSessions.date, SESSIONS));
});

async function seed(series: "cdi" | "selic", date: string, annualRate: string): Promise<void> {
  await getDb()
    .insert(macroPoints)
    .values({ series, date, asOf: new Date(`${date}T20:00:00.000Z`), annualRate });
}

describe("cdiAnnualRatesForSessions", () => {
  it("reads each session's CDI from the session before it, and no other series", async () => {
    await upsertTradingSessions(
      getDb(),
      SESSIONS.map((date) => ({
        date,
        open: `${date}T13:00:00.000Z`,
        close: `${date}T21:00:00.000Z`,
      })),
    );
    await seed("cdi", "2094-03-01", "0.1065");
    await seed("selic", "2094-03-02", "0.1500");

    const rates = await cdiAnnualRatesForSessions(getDb(), SESSIONS);

    expect(rates[0]).toBeNull();
    expect(rates[1]?.map(Number)).toEqual([0.1065]);
    expect(rates[2]).toBeNull();
  });
});
