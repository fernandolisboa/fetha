import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

const realDollarIndex = vi.hoisted(() => vi.fn());
const latestUsOvernightRate = vi.hoisted(() => vi.fn());
const latestMacroPointAtOrBefore = vi.hoisted(() => vi.fn());

vi.mock("./repositories/exchange-rate-context-repository", () => ({
  realDollarIndex,
  latestUsOvernightRate,
}));
vi.mock("./repositories/macro-repository", () => ({ latestMacroPointAtOrBefore }));

import { readDollarValuation } from "./dollar-valuation";

const db = {} as unknown as Database;
const now = new Date("2026-12-23T18:00:00.000Z");

const rows = Array.from({ length: 20 }, (_, index) => {
  const date = sessionDateSchema.parse(
    new Date(Date.UTC(2026, 11, 1 + index)).toISOString().slice(0, 10),
  );
  return {
    pair: "USDBRL" as const,
    date,
    asOf: new Date(`${date}T16:00:00.000Z`),
    rate: decimalStringSchema.parse("5.600000"),
  };
});

const cdi = (date: string) => ({ date, annualRate: "0.13650000" });
const effr = (date: string) => ({
  date: sessionDateSchema.parse(date),
  annualRate: decimalStringSchema.parse("0.0414"),
});

describe("readDollarValuation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    realDollarIndex.mockResolvedValue([]);
    latestMacroPointAtOrBefore.mockResolvedValue(cdi("2026-12-22"));
    latestUsOvernightRate.mockResolvedValue(effr("2026-12-22"));
  });

  it("reads the CDI visible now and the US rate dated by today in São Paulo", async () => {
    const found = await readDollarValuation(db, rows, now);

    expect(latestMacroPointAtOrBefore).toHaveBeenCalledWith(db, "cdi", now);
    expect(latestUsOvernightRate).toHaveBeenCalledWith(db, "2026-12-23");
    expect(found?.interest?.domestic).toEqual({ date: "2026-12-22", annualRate: "0.13650000" });
    expect(found?.interest?.breakEven.idle.change).toBe("0.136500");
    expect(found?.missing).toBe("no_index");
  });

  it.each([
    ["the CDI is missing", undefined, effr("2026-12-22")],
    ["the US rate is missing", cdi("2026-12-22"), undefined],
    ["the CDI is stale", cdi("2026-12-07"), effr("2026-12-22")],
    ["the US rate is stale", cdi("2026-12-22"), effr("2026-12-07")],
  ])("prices no break-even when %s", async (_, domestic, foreign) => {
    latestMacroPointAtOrBefore.mockResolvedValue(domestic);
    latestUsOvernightRate.mockResolvedValue(foreign);

    expect((await readDollarValuation(db, rows, now))?.interest).toBeNull();
  });

  it("still takes a rate 15 days old", async () => {
    latestMacroPointAtOrBefore.mockResolvedValue(cdi("2026-12-08"));

    expect((await readDollarValuation(db, rows, now))?.interest).not.toBeNull();
  });

  it("returns null instead of throwing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    realDollarIndex.mockRejectedValue(new Error("down"));

    expect(await readDollarValuation(db, rows, now)).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("returns null when the engine refuses the series", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    realDollarIndex.mockResolvedValue([{ month: "2026-09-15", value: "100" }]);

    expect(await readDollarValuation(db, rows, now)).toBeNull();
    log.mockRestore();
  });
});
