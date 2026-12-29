import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { cdiBenchmark, cdiRatesForSessions } from "./cdi-benchmark";

const rate = (value: string) => value as DecimalString;

describe("cdiBenchmark (docs/adr/0092 'Benchmarks')", () => {
  const day = (value: string) => [rate(value)];

  it("compounds a constant annual rate over 252 bank days into exactly one year of CDI", () => {
    const accruals = Array.from({ length: 253 }, () => day("0.1065"));
    const curve = cdiBenchmark(1_000_000, accruals);
    expect(curve).toHaveLength(253);
    expect(curve?.[0]).toBe(1_000_000);
    expect(curve?.[252]).toBe(1_106_500);
  });

  it("accrues into each session its own rates, the first session none", () => {
    // 1 000 000,00 centavos; then × 1.1065^(1/252), then × 1.15^(1/252):
    // 1.1065^(1/252) = 1.000401675..., 1.15^(1/252) = 1.000554765...
    const curve = cdiBenchmark(100_000_000, [day("0.50"), day("0.1065"), day("0.15")]);
    expect(curve).toEqual([100_000_000, 100_040_168, 100_095_666]);
  });

  it("compounds two rates into one session like two sessions of one", () => {
    const curve = cdiBenchmark(100_000_000, [null, [rate("0.1065"), rate("0.15")]]);
    expect(curve).toEqual([100_000_000, 100_095_666]);
  });

  it("is absent when a session lacks a rate: a gap would understate it silently", () => {
    expect(cdiBenchmark(1_000_000, [day("0.1"), null, day("0.1")])).toBeNull();
  });

  it("ignores the first session's own rate", () => {
    expect(cdiBenchmark(1_000_000, [null, day("0.1")])).not.toBeNull();
  });
});

describe("cdiRatesForSessions", () => {
  const session = (date: string) => ({
    date,
    open: `${date}T13:00:00.000Z`,
    close: `${date}T21:00:00.000Z`,
  });
  const point = (date: string, asOf: string, annualRate: string) => ({
    series: "cdi" as const,
    date,
    asOf,
    annualRate: rate(annualRate),
  });
  const calendar = [session("2026-03-02"), session("2026-03-03"), session("2026-03-04")];

  it("gives each session the rate dated the session before it, visible by its own close", () => {
    const rates = cdiRatesForSessions(
      [
        point("2026-03-02", "2026-03-03T13:00:00.000Z", "0.10"),
        point("2026-03-03", "2026-03-04T13:00:00.000Z", "0.11"),
      ],
      calendar,
      calendar.map((s) => s.date),
    );
    expect(rates).toEqual([null, ["0.10"], ["0.11"]]);
  });

  it("leaves a gap for a point not yet published at the close, and for a missing day", () => {
    const rates = cdiRatesForSessions(
      [point("2026-03-02", "2026-03-05T13:00:00.000Z", "0.10")],
      calendar,
      ["2026-03-03", "2026-03-04"],
    );
    expect(rates).toEqual([null, null]);
  });

  it("adds the bank day of 12-24, which has no B3 session, to the session after it", () => {
    const christmas = [session("2026-12-23"), session("2026-12-28")];
    const before = point("2026-12-23", "2026-12-28T13:00:00.000Z", "0.10");
    const eve = point("2026-12-24", "2026-12-28T13:00:00.000Z", "0.11");
    const dates = christmas.map((s) => s.date);
    expect(cdiRatesForSessions([before, eve], christmas, dates)).toEqual([null, ["0.10", "0.11"]]);
    expect(cdiRatesForSessions([before], christmas, dates)).toEqual([null, null]);
  });
});
