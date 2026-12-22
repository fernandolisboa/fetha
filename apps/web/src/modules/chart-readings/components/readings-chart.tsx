import type { Ticker } from "@fetha/contracts";
import type { Candle, CandleForm, ChartReadings } from "@fetha/engine";

import { candleDrawings } from "../candle-drawings";
import { chartDrawings } from "../drawings";
import { ChartWithReadings } from "./chart-with-readings";

export function ReadingsChart({
  ticker,
  form,
  candles,
  readings,
}: {
  ticker: Ticker;
  form: CandleForm;
  candles: Candle[];
  readings: ChartReadings | null;
}) {
  const sessions = candles.map((candle) => candle.session);
  return (
    <ChartWithReadings
      candles={candles}
      drawings={readings ? candleDrawings(chartDrawings(readings, sessions)) : []}
      adjustedHref={form === "nominal" ? `/ativos/${ticker}` : null}
    />
  );
}
