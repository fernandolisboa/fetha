import Decimal from "decimal.js";
import type { DecimalString, ForexInstrument, Instant } from "@fetha/contracts";
import {
  forexDefaults,
  type EngineError,
  type ForexMargin,
  type MarketView,
  type Note,
  type TruncationReport,
} from "../../api";
import { collectionTruncationReport } from "../batch-truncation";
import { RATIO_SCALE, toDecimalString, toDecimalStringAtLeastScale } from "../decimal";
import { defaultPipSizeOf } from "./currency";
import { stalePriceNote } from "./forex-notes";
import { marginLeverage, marginRate, type MarginBasis } from "./position-math";
import type { ForexMarginSource, AccountMoney, ForexConversionStep } from "../../api";

export const LEVERAGE_SCALE = 2;
const PIPS_SCALE = 1;
const LOTS_SCALE = 2;

export function pipSizeOf(instrument: ForexInstrument): Decimal {
  return instrument.pipSize === undefined
    ? defaultPipSizeOf(instrument.pair)
    : new Decimal(instrument.pipSize);
}

export function pipSizeString(pipSize: Decimal): DecimalString {
  return toDecimalString(pipSize, pipSize.decimalPlaces());
}

export function pipsString(pips: Decimal): DecimalString {
  return toDecimalStringAtLeastScale(pips, PIPS_SCALE);
}

export function lotsString(units: Decimal): DecimalString {
  return toDecimalStringAtLeastScale(units.div(forexDefaults.standardLotUnits), LOTS_SCALE);
}

export function forexMargin(
  required: AccountMoney,
  basis: MarginBasis & { source: ForexMarginSource },
): ForexMargin {
  return {
    required,
    leverage: toDecimalString(marginLeverage(basis), LEVERAGE_SCALE),
    rate: toDecimalString(marginRate(basis), RATIO_SCALE),
    source: basis.source,
  };
}

export function insufficientForexData(at: Instant, instruments: string[]): EngineError {
  return {
    code: "insufficient_data",
    needed: { from: at, to: at, instruments, timeframes: [], collections: ["candles", "quotes"] },
  };
}

export function staleStepNotes(steps: readonly ForexConversionStep[]): Note[] {
  return steps.flatMap((step) =>
    step.stale ? [stalePriceNote(step.pair, step.stale.session)] : [],
  );
}

export function forexTruncation(
  view: MarketView,
  instruments: readonly string[],
  at: Instant,
): TruncationReport[] {
  return [
    ...collectionTruncationReport(
      view.candles,
      (c) => c.ticker,
      (c) => c.asOf,
      "candles",
      instruments,
      at,
    ),
    ...collectionTruncationReport(
      view.quotes,
      (q) => q.ticker,
      (q) => q.asOf,
      "quotes",
      instruments,
      at,
    ),
  ];
}
