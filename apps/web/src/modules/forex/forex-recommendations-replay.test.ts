import { describe, expect, it } from "vitest";
import type { DecimalString, MinorUnits } from "@fetha/contracts";

import { findForexIdea } from "./find-forex-ideas";
import { scoreForexIdea, type StoredForexIdea } from "./score-forex-idea";
import { buildForexView } from "./forex-view";
import { replayHourlyBar, REPLAY_FALL_START } from "./e2e-forex-replay";
import type { ForexHourlyBar, ForexPair } from "./forex-types";
import { forexStrategyById } from "./strategy-catalog";

const HOUR_MS = 3_600_000;
const PAIR: ForexPair = "EURUSD";
const SPREAD_PIP = "1" as DecimalString;
const NO_SLIPPAGE = "0" as DecimalString;
const RISK_FRACTION = "0.02" as DecimalString;
const CAPITAL = 1_000_000 as MinorUnits;

// docs/adr/0090 section 15's spec reads EURUSD at T1 and T2, both derived from the replay series
// rather than guessed (forex-recommendations.spec.ts imports neither value directly — Playwright
// specs never import `src/modules/forex` — but must keep its two clock-cookie literals equal to
// these).
//
// T1: two hours after the close of the D1 bar that precedes `REPLAY_FALL_START`'s session. That
// bar closes 2027-01-18T22:00:00Z (the forex day ending 17:00 New York); two hours later the
// newest closed D1 slot is still that bar, and the trend reference (`fx-trend-sma-50-200`) gives
// a long idea there (SMA(50) > SMA(200) on D1 at that instant, `e2e-forex-replay.test.ts`).
export const T1 = new Date("2027-01-19T00:00:00Z");

// T2: the fall crosses the idea's stop inside the D1 session that opens at T1's own signal bar
// close and runs to 2027-01-19T22:00:00Z (that session's own close); scoring reads whole D1 bars,
// so the earliest instant it can see that full session is its own close, plus one hour.
export const T2 = new Date("2027-01-19T23:00:00Z");

function hoursFrom(start: Date, end: Date): ForexHourlyBar[] {
  const bars: ForexHourlyBar[] = [];
  for (let at = start.getTime(); at <= end.getTime(); at += HOUR_MS) {
    bars.push(replayHourlyBar(PAIR, new Date(at), "twelve_data"));
  }
  return bars;
}

function viewUntil(until: Date) {
  const start = new Date(until.getTime() - 400 * 24 * HOUR_MS);
  const hourly = new Map([[PAIR, hoursFrom(start, until)]]);
  return buildForexView({
    pair: PAIR,
    timeframe: "D1",
    until,
    source: "twelve_data",
    accountCurrency: "USD",
    hourly,
  });
}

describe("the forex-recommendations.spec.ts fixture (docs/adr/0090 section 15)", () => {
  it("T1 falls strictly before the documented fall, and T2 strictly after it", () => {
    expect(T1.getTime()).toBeLessThan(REPLAY_FALL_START.getTime());
    expect(T2.getTime()).toBeGreaterThan(REPLAY_FALL_START.getTime());
  });

  it("gives a long EURUSD idea from the trend reference at T1", async () => {
    const trend = forexStrategyById("fx-trend-sma-50-200");
    if (!trend) throw new Error("test setup: no trend reference in the catalog");

    const result = await findForexIdea(
      {
        pair: PAIR,
        strategyId: trend.id,
        definition: trend.definition,
        timeframe: "D1",
        view: viewUntil(T1),
        instrument: { pair: PAIR, spreadPips: SPREAD_PIP },
        hasSpread: true,
        account: { currency: "USD" },
        capitalMinor: CAPITAL,
        riskFraction: RISK_FRACTION,
        slippagePips: NO_SLIPPAGE,
      },
      T1.toISOString(),
    );
    if (result.kind !== "idea") throw new Error(`expected an idea, got ${result.kind}`);

    expect(result.signal.side).toBe("buy");
    expect(result.pair).toBe(PAIR);
    expect(result.pricing.risk).not.toBeNull();

    const idea: StoredForexIdea = {
      definition: trend.definition,
      side: "long",
      pair: PAIR,
      timeframe: "D1",
      source: "twelve_data",
      signalAt: result.signal.at,
      account: { currency: "USD" },
      capitalMinor: CAPITAL,
      fraction: RISK_FRACTION,
      slippagePips: NO_SLIPPAGE,
      instrument: { pair: PAIR, spreadPips: SPREAD_PIP },
    };

    const score = await scoreForexIdea({
      idea,
      view: viewUntil(T2),
      now: T2.toISOString(),
      userPairs: [PAIR],
      activeSource: "twelve_data",
      historyComplete: true,
    });
    if (score.kind !== "closed") throw new Error(`expected a closed score, got ${score.kind}`);

    expect(score.operation.closeReason).toBe("stop");
    expect(score.operation.swap).toBeNull();
    expect(score.operation.slippage.minorUnits).toBe(0);
    const risk = result.pricing.risk;
    if (risk === null) throw new Error("expected the card to price a risk");
    expect(score.operation.pnl.currency).toBe(risk.currency);
    expect(score.operation.pnl.minorUnits).toBe(0 - risk.minorUnits);
  });
});
