import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { engine } from "@fetha/engine";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readExchangeRates } from "./exchange-rate-reading";

const rows = Array.from({ length: 30 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 1 + index)).toISOString().slice(0, 10);
  return {
    pair: "USDBRL" as const,
    date: sessionDateSchema.parse(date),
    asOf: new Date(`${date}T16:30:00.000Z`),
    rate: decimalStringSchema.parse("5.000000"),
  };
});

describe("readExchangeRates", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the rates published by the instant", async () => {
    const reading = await readExchangeRates(rows, new Date("2026-11-25T17:00:00.000Z"));
    expect(reading).toMatchObject({ date: "2026-11-25", rate: "5.0000", trend: null });
    expect(reading?.averages[0]).toMatchObject({ length: 20, latest: "5.0000" });
  });

  it("is null when the engine refuses the rates", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const zero = rows.map((row) => ({ ...row, rate: decimalStringSchema.parse("0") }));
    expect(await readExchangeRates(zero, new Date("2026-12-01T17:00:00.000Z"))).toBeNull();
  });

  it("is null when the engine throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(engine, "exchangeRateReading").mockRejectedValue(new Error("boom"));
    expect(await readExchangeRates(rows, new Date("2026-12-01T17:00:00.000Z"))).toBeNull();
  });
});
