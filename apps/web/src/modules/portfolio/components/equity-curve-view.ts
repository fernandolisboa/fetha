import { Decimal } from "decimal.js";
import { z } from "zod";
import {
  centavosSchema,
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type Centavos,
  type DecimalString,
  type SessionDate,
} from "@fetha/contracts";

import type { EquityCurve, EquityCurvePoint } from "../paper-equity-curve";

const pointSchema = z.strictObject({
  session: sessionDateSchema,
  equity: centavosSchema,
  cash: centavosSchema,
  pnl: centavosSchema,
  drawdown: decimalStringSchema,
});

const curveSchema = z.strictObject({
  points: z.array(pointSchema),
  benchmarks: z.strictObject({
    cdi: z.array(centavosSchema).nullable(),
    ibov: z.array(centavosSchema).nullable(),
  }),
  splitWarnings: z.array(z.strictObject({ ticker: tickerSchema, session: sessionDateSchema })),
  pendingSettlement: z.array(sessionDateSchema),
  noProventos: z.literal(true),
});

const bodySchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("ok"), curve: curveSchema }),
  z.strictObject({ status: z.literal("unpriced"), session: sessionDateSchema }),
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({ status: z.literal("too_large") }),
  z.strictObject({ status: z.literal("rate_limited") }),
  z.strictObject({ status: z.literal("not_found") }),
]);

export type CurveState =
  | { kind: "ok"; curve: EquityCurve }
  | { kind: "unpriced"; session: SessionDate }
  | { kind: "unavailable" | "too_large" | "rate_limited" | "not_found" | "failed" };

export function parseEquityCurveResponse(body: unknown): CurveState {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { kind: "failed" };
  const value = parsed.data;
  switch (value.status) {
    case "ok":
      return { kind: "ok", curve: value.curve };
    case "unpriced":
      return { kind: "unpriced", session: value.session };
    case "unavailable":
    case "too_large":
    case "rate_limited":
    case "not_found":
      return { kind: value.status };
  }
}

export interface CurveRow {
  session: SessionDate;
  equity: Centavos;
  cdi: Centavos | null;
  ibov: Centavos | null;
  drawdown: DecimalString;
}

export function curveRows(curve: EquityCurve): CurveRow[] {
  return curve.points.map((point, index) => ({
    session: point.session,
    equity: point.equity,
    cdi: curve.benchmarks.cdi?.[index] ?? null,
    ibov: curve.benchmarks.ibov?.[index] ?? null,
    drawdown: point.drawdown,
  }));
}

export interface CurveSummary {
  last: EquityCurvePoint;
  pnlReturn: DecimalString | null;
  // Signed as the loss it is, so it reads "−5%" beside the P&L.
  maxDrawdown: DecimalString;
  sessions: number;
}

export function curveSummary(curve: EquityCurve): CurveSummary | null {
  const last = curve.points.at(-1);
  if (!last) return null;
  const startingCash = new Decimal(last.equity).minus(last.pnl);
  const maxDrawdown = curve.points.reduce(
    (deepest, point) => Decimal.max(deepest, point.drawdown),
    new Decimal(0),
  );
  return {
    last,
    pnlReturn: startingCash.isZero()
      ? null
      : decimalStringSchema.parse(new Decimal(last.pnl).div(startingCash).toFixed(6)),
    maxDrawdown: decimalStringSchema.parse(maxDrawdown.neg().toFixed(6)),
    sessions: curve.points.length,
  };
}

// A CDI series with a gap (a session with no visible rate) is null as a whole, and so is IBOV with
// no close on the first session (docs/adr/0092 "Implementation notes"): the panel says so instead
// of drawing a flat line.
export function missingBenchmarks(curve: EquityCurve): ("cdi" | "ibov")[] {
  if (curve.points.length === 0) return [];
  return (["cdi", "ibov"] as const).filter((name) => curve.benchmarks[name] === null);
}

// docs/adr/0092 "Implementation notes": an expired leg drops out of the mark until its settlement
// is confirmed on the Carteira; the panel names the session that started.
export function pendingSettlementSince(curve: EquityCurve): SessionDate | null {
  return curve.pendingSettlement[0] ?? null;
}
