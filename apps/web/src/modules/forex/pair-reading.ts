import { Decimal } from "decimal.js";
import type { DecimalString, ForexInstrument, IndicatorSpec, SessionDate } from "@fetha/contracts";
import {
  assetReadingThresholds,
  engine,
  forexDefaults,
  type MarketView,
  type MomentumLabel,
  type TrendLabel,
} from "@fetha/engine";

import type { ForexPair } from "./forex-types";

const t = assetReadingThresholds;
const READING_INDICATORS: IndicatorSpec[] = [
  { kind: "sma", length: t.smaShortLength },
  { kind: "sma", length: t.smaLongLength },
  { kind: "rsi", length: t.rsiLength },
  { kind: "atr", length: t.atrLength },
];

export interface ForexPairValues {
  session: SessionDate;
  close: DecimalString;
  smaShort: DecimalString | null;
  smaLong: DecimalString | null;
  rsi: DecimalString | null;
  atr: DecimalString | null;
}

export interface ForexPairReading {
  session: SessionDate;
  close: DecimalString;
  trend: {
    label: TrendLabel | null;
    smaShort: DecimalString | null;
    smaLong: DecimalString | null;
  };
  momentum: { label: MomentumLabel | null; rsi: DecimalString | null };
  atr: DecimalString | null;
  atrPips: DecimalString | null;
}

function trendOf(close: Decimal, smaShort: Decimal, smaLong: Decimal): TrendLabel {
  if (close.greaterThan(smaShort) && smaShort.greaterThan(smaLong)) return "up";
  if (close.lessThan(smaShort) && smaShort.lessThan(smaLong)) return "down";
  return "sideways";
}

function momentumOf(rsi: Decimal): MomentumLabel {
  if (rsi.lessThanOrEqualTo(t.rsiOversold)) return "oversold";
  if (rsi.greaterThanOrEqualTo(t.rsiOverbought)) return "overbought";
  return "neutral";
}

export function defaultPipSize(pair: ForexPair): string {
  return pair.slice(3) === "JPY" ? forexDefaults.jpyQuotedPipSize : forexDefaults.pipSize;
}

// ADR-0059's trend and momentum rules on the engine's thresholds; ATR in pips with no calm/wide
// label, since ADR-0059's bands are calibrated on stocks (docs/adr/0090 section 2).
export function forexPairReading(
  values: ForexPairValues,
  pair: ForexPair,
  pipSize?: DecimalString,
): ForexPairReading {
  const { close, smaShort, smaLong, rsi, atr } = values;
  return {
    session: values.session,
    close,
    trend: {
      label:
        smaShort === null || smaLong === null
          ? null
          : trendOf(new Decimal(close), new Decimal(smaShort), new Decimal(smaLong)),
      smaShort,
      smaLong,
    },
    momentum: { label: rsi === null ? null : momentumOf(new Decimal(rsi)), rsi },
    atr,
    atrPips:
      atr === null
        ? null
        : (new Decimal(atr).dividedBy(pipSize ?? defaultPipSize(pair)).toFixed() as DecimalString),
  };
}

export async function readForexPair(
  view: MarketView,
  instrument: ForexInstrument,
  at: Date,
): Promise<ForexPairReading | null> {
  const result = await engine.indicators({
    view,
    ticker: instrument.pair,
    timeframe: "D1",
    indicators: READING_INDICATORS,
    at: at.toISOString(),
    instrument,
  });
  if (!result.ok) return null;
  const last = result.value.candles.at(-1);
  if (!last) return null;
  const [smaShort, smaLong, rsi, atr] = result.value.series.map(
    (series) => series.values.at(-1) ?? null,
  );
  return forexPairReading(
    {
      session: last.session,
      close: last.close,
      smaShort: smaShort ?? null,
      smaLong: smaLong ?? null,
      rsi: rsi ?? null,
      atr: atr ?? null,
    },
    instrument.pair,
    instrument.pipSize,
  );
}
