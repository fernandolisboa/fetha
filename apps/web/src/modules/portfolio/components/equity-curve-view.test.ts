import { describe, expect, it } from "vitest";
import type { Centavos, DecimalString } from "@fetha/contracts";

import type { EquityCurve } from "../paper-equity-curve";

import {
  curveRows,
  curveSummary,
  missingBenchmarks,
  parseEquityCurveResponse,
  pendingSettlementSince,
} from "./equity-curve-view";

const point = (session: string, equity: number, pnl: number, drawdown: string) => ({
  session,
  equity: equity as Centavos,
  cash: 0 as Centavos,
  pnl: pnl as Centavos,
  drawdown: drawdown as DecimalString,
});

const curve: EquityCurve = {
  points: [
    point("2025-03-10", 10_000_000, 0, "0.000000"),
    point("2025-03-11", 10_200_000, 200_000, "0.000000"),
    point("2025-03-12", 9_690_000, -310_000, "0.050000"),
  ],
  benchmarks: {
    cdi: [10_000_000, 10_004_000, 10_008_000] as Centavos[],
    ibov: [10_000_000, 9_900_000, 10_100_000] as Centavos[],
  },
  splitWarnings: [{ ticker: "PETR4", session: "2025-03-12" }],
  pendingSettlement: [],
  noProventos: true,
};

describe("parseEquityCurveResponse", () => {
  it("reads every body the curve route answers with", () => {
    expect(parseEquityCurveResponse({ status: "ok", curve })).toEqual({ kind: "ok", curve });
    expect(parseEquityCurveResponse({ status: "unpriced", session: "2025-03-11" })).toEqual({
      kind: "unpriced",
      session: "2025-03-11",
    });
    expect(parseEquityCurveResponse({ status: "unavailable" })).toEqual({ kind: "unavailable" });
    expect(parseEquityCurveResponse({ status: "too_large" })).toEqual({ kind: "too_large" });
    expect(parseEquityCurveResponse({ status: "rate_limited" })).toEqual({ kind: "rate_limited" });
    expect(parseEquityCurveResponse({ status: "not_found" })).toEqual({ kind: "not_found" });
  });

  it("treats anything else as a failure, never as a curve", () => {
    expect(parseEquityCurveResponse({ status: "unauthenticated" })).toEqual({ kind: "failed" });
    expect(parseEquityCurveResponse(null)).toEqual({ kind: "failed" });
    expect(
      parseEquityCurveResponse({ status: "ok", curve: { ...curve, points: [{ equity: 1.5 }] } }),
    ).toEqual({ kind: "failed" });
  });
});

describe("curveRows", () => {
  it("lines each benchmark up with its session", () => {
    expect(curveRows(curve)[1]).toEqual({
      session: "2025-03-11",
      equity: 10_200_000,
      cdi: 10_004_000,
      ibov: 9_900_000,
      drawdown: "0.000000",
    });
  });

  it("leaves a missing benchmark empty", () => {
    const rows = curveRows({ ...curve, benchmarks: { cdi: null, ibov: null } });
    expect(rows.map((row) => [row.cdi, row.ibov])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });
});

describe("curveSummary", () => {
  it("reads the last session's figures, its return on the starting cash and the deepest drawdown", () => {
    expect(curveSummary(curve)).toEqual({
      last: curve.points[2],
      pnlReturn: "-0.031000",
      maxDrawdown: "-0.050000",
      sessions: 3,
    });
  });

  it("has nothing to summarize without a point", () => {
    expect(curveSummary({ ...curve, points: [] })).toBeNull();
  });
});

describe("missingBenchmarks", () => {
  it("names each benchmark the route could not build", () => {
    expect(missingBenchmarks(curve)).toEqual([]);
    expect(missingBenchmarks({ ...curve, benchmarks: { cdi: null, ibov: [] } })).toEqual(["cdi"]);
    expect(missingBenchmarks({ ...curve, benchmarks: { cdi: null, ibov: null } })).toEqual([
      "cdi",
      "ibov",
    ]);
    expect(
      missingBenchmarks({ ...curve, points: [], benchmarks: { cdi: null, ibov: null } }),
    ).toEqual([]);
  });
});

describe("pendingSettlementSince", () => {
  it("names the first session an expired leg awaits settlement, or none", () => {
    expect(pendingSettlementSince(curve)).toBeNull();
    expect(
      pendingSettlementSince({ ...curve, pendingSettlement: ["2025-03-11", "2025-03-12"] }),
    ).toBe("2025-03-11");
  });
});
