import { describe, expect, it } from "vitest";
import type { ForexInstrument } from "@fetha/contracts";
import { decimalString } from "../../test/support";
import { instrument } from "../../test/forex-support";
import {
  accountError,
  instantError,
  instrumentError,
  isForexUnitCount,
  parseDecimalInput,
  positiveDecimalError,
} from "./forex-input";

const pathOf = (error: { code: string } | null): string | null =>
  error && error.code === "invalid_input" && "path" in error ? String(error.path) : null;

describe("forex input checks (ADR-0088, whole-call errors)", () => {
  it("parses canonical decimals only", () => {
    expect(parseDecimalInput("1.08")?.toString()).toBe("1.08");
    expect(parseDecimalInput("1e5")).toBeNull();
    expect(parseDecimalInput("abc")).toBeNull();
  });

  it("bounds a unit count to 1..100,000,000 whole units", () => {
    expect(isForexUnitCount(1)).toBe(true);
    expect(isForexUnitCount(100_000_000)).toBe(true);
    expect(isForexUnitCount(0)).toBe(false);
    expect(isForexUnitCount(100_000_001)).toBe(false);
    expect(isForexUnitCount(1.5)).toBe(false);
  });

  it("bounds an instant to 1987-01-01 through 2099-12-31", () => {
    expect(instantError("2099-12-31T23:59:59.999Z", "at")).toBeNull();
    expect(pathOf(instantError("2100-01-01T00:00:00.000Z", "at"))).toBe("at");
    expect(pathOf(instantError("9999-12-31T00:00:00.000Z", "at"))).toBe("at");
  });

  it("accepts only the canonical instant form", () => {
    expect(pathOf(instantError("2024-07-02", "at"))).toBe("at");
    expect(pathOf(instantError("July 2, 2024", "at"))).toBe("at");
    expect(pathOf(instantError("2024-07-02T12:00:00Z", "at"))).toBe("at");
    expect(pathOf(instantError("2024-02-30T12:00:00.000Z", "at"))).toBe("at");
  });

  it("rejects an unparseable instant and one before 1987-01-01", () => {
    expect(instantError("1987-01-01T00:00:00.000Z", "at")).toBeNull();
    expect(pathOf(instantError("1986-12-31T23:59:59.999Z", "at"))).toBe("at");
    expect(pathOf(instantError("not an instant", "at"))).toBe("at");
  });

  it("rejects a non-positive or malformed price", () => {
    expect(positiveDecimalError(undefined, "stop")).toBeNull();
    expect(positiveDecimalError(decimalString("1.1"), "stop")).toBeNull();
    expect(pathOf(positiveDecimalError(decimalString("0"), "stop"))).toBe("stop");
    expect(pathOf(positiveDecimalError(decimalString("x"), "stop"))).toBe("stop");
  });

  it("rejects an unknown account currency and a stop-out level outside (0, 1]", () => {
    expect(accountError({ currency: "USD" })).toBeNull();
    expect(accountError({ currency: "USD", stopOutLevel: decimalString("1") })).toBeNull();
    expect(pathOf(accountError({ currency: "SEK" as "USD" }))).toBe("account.currency");
    expect(pathOf(accountError({ currency: "USD", stopOutLevel: decimalString("0") }))).toBe(
      "account.stopOutLevel",
    );
    expect(pathOf(accountError({ currency: "USD", stopOutLevel: decimalString("1.01") }))).toBe(
      "account.stopOutLevel",
    );
  });

  it.each<[string, ForexInstrument, string]>([
    ["a malformed pair", instrument("EURUS"), "instrument.pair"],
    [
      "a zero pip size",
      instrument("EURUSD", { pipSize: decimalString("0") }),
      "instrument.pipSize",
    ],
    [
      "a minimum trade size of zero",
      instrument("EURUSD", { minimumTradeSize: 0 as never }),
      "instrument.minimumTradeSize",
    ],
    [
      "a negative spread",
      instrument("EURUSD", { spreadPips: decimalString("-0.1") }),
      "instrument.spreadPips",
    ],
    [
      "a leverage below 1",
      instrument("EURUSD", { margin: { kind: "leverage", ratio: decimalString("0.5") } }),
      "instrument.margin.ratio",
    ],
    [
      "a margin rate of zero",
      instrument("EURUSD", { margin: { kind: "rate", rate: decimalString("0") } }),
      "instrument.margin.rate",
    ],
    [
      "a margin rate above 1",
      instrument("EURUSD", { margin: { kind: "rate", rate: decimalString("1.5") } }),
      "instrument.margin.rate",
    ],
    [
      "a malformed long swap rate",
      instrument("EURUSD", {
        swap: { kind: "annual_rate", long: decimalString("x"), short: decimalString("0") },
      }),
      "instrument.swap.long",
    ],
    [
      "a malformed short swap rate",
      instrument("EURUSD", {
        swap: { kind: "pips_per_night", long: decimalString("0"), short: decimalString("x") },
      }),
      "instrument.swap.short",
    ],
    [
      "eight rollover nights",
      instrument("EURUSD", {
        rolloverNights: { monday: 1, tuesday: 1, wednesday: 8, thursday: 1, friday: 1 },
      }),
      "instrument.rolloverNights.wednesday",
    ],
    [
      "a negative rollover night count",
      instrument("EURUSD", {
        rolloverNights: { monday: -1, tuesday: 1, wednesday: 3, thursday: 1, friday: 1 },
      }),
      "instrument.rolloverNights.monday",
    ],
  ])("rejects %s", (_name, given, path) => {
    expect(pathOf(instrumentError(given, "instrument"))).toBe(path);
  });

  it("accepts a fully specified instrument", () => {
    expect(
      instrumentError(
        instrument("USDJPY", {
          pipSize: decimalString("0.01"),
          minimumTradeSize: 1000 as never,
          margin: { kind: "leverage", ratio: decimalString("1") },
          spreadPips: decimalString("0"),
          swap: {
            kind: "annual_rate",
            long: decimalString("-0.01"),
            short: decimalString("0.005"),
          },
          rolloverNights: { monday: 0, tuesday: 1, wednesday: 7, thursday: 1, friday: 1 },
        }),
        "instrument",
      ),
    ).toBeNull();
  });

  it("never echoes the caller's string, whatever its length", () => {
    const long = "X".repeat(10_000);
    expect(instrumentError(instrument(long), "instrument")).toEqual({
      code: "invalid_input",
      path: "instrument.pair",
      message: "not a forex pair",
    });
    expect(accountError({ currency: long as never })).toEqual({
      code: "invalid_input",
      path: "account.currency",
      message: "not a supported account currency",
    });
    expect(instantError(long, "at")).toEqual({
      code: "invalid_input",
      path: "at",
      message: "not a valid instant",
    });
  });
});
