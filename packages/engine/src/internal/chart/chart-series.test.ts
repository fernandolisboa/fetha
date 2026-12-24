import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chartReadingThresholds, type CorporateActionFactor, type MarketView } from "../../api";
import {
  AZEV_EX_DATE,
  azevCandles,
  candle,
  chartView,
  sessionAt,
  weekdayCalendar,
  weekdaySessions,
} from "../../test/chart-fixture";
import { decimalString } from "../../test/support";
import { buildChartSeries, calendarPositions } from "./chart-series";

function seriesOf(view: MarketView, ticker: string) {
  const result = buildChartSeries({
    candles: view.candles,
    corporateActions: view.corporateActions,
    positions: calendarPositions(view.calendar),
    ticker,
    at: sessionAt(view.calendar, -1).close,
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function factorAt(
  view: MarketView,
  ticker: string,
  exDate: string,
  factor: string,
): CorporateActionFactor {
  const session = view.calendar.find((s) => s.date === exDate);
  if (!session) throw new Error(`no session on ${exDate}`);
  return { ticker, exDate: session.date, asOf: session.open, factor: decimalString(factor) };
}

const calendar = weekdayCalendar(22);
const jumpAt = 21;

// Every session trades 1% to each side of its price but for the last, which opens at `open` and
// ranges `share` to each side of it.
function jumping(before: number, open: number, share: number): MarketView {
  return chartView(
    calendar,
    calendar.map((session, i) => {
      const price = i === jumpAt ? open : before;
      const side = i === jumpAt ? share : 0.01;
      return candle("PETR4", session, {
        open: price,
        high: price * (1 + side),
        low: price * (1 - side),
        close: price,
      });
    }),
  );
}

const WIDE = 0.2;
const NARROW = 0.005;

describe("buildChartSeries: a gap too large to be a move of the market", () => {
  it("publishes the bound as the fall side of 5 times", () => {
    expect(chartReadingThresholds.priceJumpInterruptRatio).toBe("0.2");
  });

  it.each([
    ["a fall to exactly 1/5", 100, 20, "0.200000", true],
    ["a fall to just above 1/5", 100, 20.01, "0.200100", false],
    ["a rise of exactly 5 times", 20, 100, "5.000000", true],
    ["a rise just short of 5 times", 20.01, 100, "4.997501", false],
    ["a halving", 100, 50, "0.500000", false],
  ])("reads %s on the widest session", (_, before, open, ratio, interrupts) => {
    const series = seriesOf(jumping(before, open, WIDE), "PETR4");
    expect(series.priceJumps).toEqual([
      { ticker: "PETR4", session: sessionAt(calendar, jumpAt).date, ratio, interrupts },
    ]);
    expect(series.segments).toHaveLength(interrupts ? 2 : 1);
  });

  const prices = fc.integer({ min: 100, max: 100_000 }).map((cents) => cents / 100);

  it("interrupts at 5 times or more whatever the range, and leaves the range rule below", () => {
    fc.assert(
      fc.property(prices, prices, fc.boolean(), (before, open, wide) => {
        const [jump] = seriesOf(jumping(before, open, wide ? WIDE : NARROW), "PETR4").priceJumps;
        const ratio = new Decimal(open.toFixed(2)).div(before.toFixed(2));
        if (ratio.gt("0.7") && ratio.lt(new Decimal(1).div("0.7"))) {
          expect(jump).toBeUndefined();
          return;
        }
        expect(jump?.interrupts).toBe(ratio.lte("0.2") || ratio.gte(5) || !wide);
      }),
    );
  });

  it("removes a jump at or beyond the bound once its factor is recorded", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 500 }),
        fc.constantFrom("0.01", "0.02", "0.05", "0.1", "0.125", "0.2", "5", "8", "10", "20", "100"),
        fc.boolean(),
        (units, factor, wide) => {
          const before = new Decimal(factor).lt(1) ? units * 100 : units;
          const open = new Decimal(before).mul(factor).toNumber();
          const view = jumping(before, open, wide ? WIDE : NARROW);
          expect(seriesOf(view, "PETR4").priceJumps).toMatchObject([{ interrupts: true }]);
          view.corporateActions = [
            factorAt(view, "PETR4", sessionAt(calendar, jumpAt).date, factor),
          ];
          expect(seriesOf(view, "PETR4").priceJumps).toEqual([]);
        },
      ),
    );
  });

  describe("AZEV3's reverse split of June 2026", () => {
    const june = weekdaySessions("2026-05-28", AZEV_EX_DATE, ["2026-06-04"]);
    const view = chartView(june, azevCandles(june));

    it("interrupts without the factor, though the session ranged wider than the 20 before", () => {
      expect(june).toHaveLength(21);
      const series = seriesOf(view, "AZEV3");
      expect(series.priceJumps).toEqual([
        { ticker: "AZEV3", session: AZEV_EX_DATE, ratio: "20.000000", interrupts: true },
      ]);
      expect(series.segments).toHaveLength(2);
    });

    it("is one series with the factor of 20", () => {
      const series = seriesOf(
        { ...view, corporateActions: [factorAt(view, "AZEV3", AZEV_EX_DATE, "20")] },
        "AZEV3",
      );
      expect(series.priceJumps).toEqual([]);
      expect(series.segments).toHaveLength(1);
    });
  });
});
