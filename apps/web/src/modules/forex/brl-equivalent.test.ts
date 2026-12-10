import { beforeEach, describe, expect, it, vi } from "vitest";
import { forexUnitsSchema, type DecimalString, type Instant } from "@fetha/contracts";
import type { MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";

const latestExchangeRateAt = vi.fn();
vi.mock("@/modules/market-data", async () => {
  const actual =
    await vi.importActual<typeof import("@/modules/market-data")>("@/modules/market-data");
  return { ...actual, latestExchangeRateAt };
});

const { keepsCandleInBrlView, priceForexBrlRisk } = await import("./brl-equivalent");

const AT = "2026-12-02T19:00:00.000Z" as Instant;

function emptyView(): MarketView {
  return {
    calendar: [],
    candles: [],
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

const baseInput = {
  db: {} as unknown as Database,
  view: emptyView(),
  pair: "EURUSD" as const,
  at: AT,
  side: "buy" as const,
  units: forexUnitsSchema.parse(1000),
  entry: "1.10000" as DecimalString,
  stop: "1.09000" as DecimalString,
  instrument: { pair: "EURUSD" as const },
};

function ptaxRow(asOf: string, date: string, rate: string) {
  return { pair: "USDBRL", date, asOf: new Date(asOf), rate: rate as DecimalString };
}

beforeEach(() => {
  latestExchangeRateAt.mockReset();
});

describe("priceForexBrlRisk", () => {
  it("prices the risk in BRL over a fresh PTAX point", async () => {
    latestExchangeRateAt.mockImplementation((_db: unknown, pair: string) =>
      pair === "USDBRL"
        ? Promise.resolve(ptaxRow("2026-12-02T16:30:00.000Z", "2026-12-02", "5.43000000"))
        : Promise.resolve(undefined),
    );

    const result = await priceForexBrlRisk({ ...baseInput, accountCurrency: "USD" });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.rate).toBe("5.43000");
    expect(result.asOf).toBe("2026-12-02");
    expect(result.stale).toBe(false);
    expect(result.risk.currency).toBe("BRL");
    // entry 1.10000 minus stop 1.09000 over 1000 units is a 10.00 USD risk; at PTAX 5.43000 that
    // is R$ 54.30, 5430 centavos.
    expect(result.risk.minorUnits).toBe(5430);
  });

  it("flags a stale PTAX point, named by its own session", async () => {
    latestExchangeRateAt.mockImplementation((_db: unknown, pair: string) =>
      pair === "USDBRL"
        ? Promise.resolve(ptaxRow("2026-11-20T16:30:00.000Z", "2026-11-20", "5.40000000"))
        : Promise.resolve(undefined),
    );

    const result = await priceForexBrlRisk({ ...baseInput, accountCurrency: "USD" });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.stale).toBe(true);
  });

  it("is missing when no PTAX point is visible at or before the signal bar", async () => {
    latestExchangeRateAt.mockResolvedValue(undefined);

    const result = await priceForexBrlRisk({ ...baseInput, accountCurrency: "USD" });

    expect(result.status).toBe("missing");
  });

  it("makes no PTAX call and skips pricing in a BRL account", async () => {
    const result = await priceForexBrlRisk({ ...baseInput, accountCurrency: "BRL" });

    expect(result.status).toBe("not_needed");
    expect(latestExchangeRateAt).not.toHaveBeenCalled();
  });

  it("prices the idea's own USDBRL pair directly, with no PTAX rate to show", async () => {
    latestExchangeRateAt.mockResolvedValue(undefined);

    const result = await priceForexBrlRisk({
      ...baseInput,
      pair: "USDBRL",
      instrument: { pair: "USDBRL" },
      accountCurrency: "USD",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.rate).toBeUndefined();
    expect(result.stale).toBe(false);
  });
});

describe("keepsCandleInBrlView", () => {
  it("drops USDBRL and EURBRL candles that are not the idea's own pair", () => {
    expect(keepsCandleInBrlView("USDBRL", "EURUSD")).toBe(false);
    expect(keepsCandleInBrlView("EURBRL", "EURUSD")).toBe(false);
  });

  it("keeps a USDBRL/EURBRL candle when that pair is the idea's own", () => {
    expect(keepsCandleInBrlView("USDBRL", "USDBRL")).toBe(true);
    expect(keepsCandleInBrlView("EURBRL", "EURBRL")).toBe(true);
  });

  it("keeps every other pair's candles untouched", () => {
    expect(keepsCandleInBrlView("EURUSD", "EURUSD")).toBe(true);
    expect(keepsCandleInBrlView("GBPUSD", "EURUSD")).toBe(true);
  });
});
