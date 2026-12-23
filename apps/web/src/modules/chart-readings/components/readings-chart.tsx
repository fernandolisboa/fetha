import type { SessionDate, Ticker } from "@fetha/contracts";
import type { Candle, CandleForm, ChartReadings, ExpectedRange } from "@fetha/engine";

import { CandleFormToggle, expectedRangeProjection } from "@/modules/market-data/client";

import { candleDrawings, expectedRangeDrawings } from "../candle-drawings";
import { chartDrawings } from "../drawings";
import { ChartWithReadings } from "./chart-with-readings";

export function ReadingsChart({
  ticker,
  form,
  candles,
  readings,
  expectedRange,
  ahead,
}: {
  ticker: Ticker;
  form: CandleForm;
  candles: Candle[];
  readings: ChartReadings | null;
  expectedRange: ExpectedRange | null;
  ahead: SessionDate[];
}) {
  const sessions = candles.map((candle) => candle.session);
  const expected =
    form === "nominal" ? null : expectedRangeProjection(expectedRange, ahead, sessions.at(-1));
  return (
    <ChartWithReadings
      candles={candles}
      drawings={[
        ...(readings ? candleDrawings(chartDrawings(readings, sessions)) : []),
        ...(expected ? expectedRangeDrawings(expected.lines) : []),
      ]}
      ahead={expected?.ahead}
      adjustedHref={form === "nominal" ? `/ativos/${ticker}` : null}
      priceControl={<CandleFormToggle ticker={ticker} form={form} />}
    />
  );
}
