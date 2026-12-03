import Decimal from "decimal.js";
import type { DecimalString, ForexUnits, SessionDate } from "@fetha/contracts";
import {
  forexDefaults,
  type EngineError,
  type ForexOperationPricing,
  type Note,
  type PriceForexOperationInput,
  type PriceSource,
  type Result,
  type Side,
} from "../../api";
import { RATIO_SCALE, toDecimalString } from "../decimal";
import { err, invalidInput } from "../errors";
import {
  conversionCandidates,
  conversionFactor,
  conversionSteps,
  findConversionRoute,
  referencedInstruments,
} from "./conversion";
import { quoteCurrencyOf } from "./currency";
import {
  accountError,
  instantError,
  instrumentError,
  isForexUnitCount,
  MAX_FOREX_UNITS,
  positiveDecimalError,
  unitIntervalError,
} from "./forex-input";
import {
  orderedNotes,
  SPREAD_NOT_MODELED_NOTE,
  stalePriceNote,
  SWAP_NOT_MODELED_NOTE,
} from "./forex-notes";
import { forexViewError } from "./forex-view";
import { accountMoneyAll, toMajorUnits } from "./money";
import {
  marginRequired,
  notionalAmount,
  pipValueAmount,
  resolveMarginBasis,
  rewardAmount,
  riskAmount,
  spreadCostAmount,
  swapNightAmount,
  unitsByRisk,
} from "./position-math";
import { forexPriceString, readForexPrice, staleAt, type ForexReading } from "./price-reading";
import type { ProvenanceBase } from "../provenance";
import {
  forexMargin,
  forexTruncation,
  insufficientForexData,
  lotsString,
  pipSizeOf,
  pipSizeString,
  pipsString,
  staleStepNotes,
} from "./shared";

function sizeError(input: PriceForexOperationInput): EngineError | null {
  const { size } = input;
  switch (size.kind) {
    case "units":
      return isForexUnitCount(size.units)
        ? null
        : invalidInput("size.units", "must be a whole number of units from 1 to 100,000,000");
    case "fixed_risk": {
      const fractionError = unitIntervalError(size.fraction, "size.fraction");
      if (fractionError) return fractionError;
      if (!Number.isSafeInteger(size.capital) || size.capital <= 0) {
        return invalidInput(
          "size.capital",
          "capital must be a positive whole number of minor units",
        );
      }
      return null;
    }
  }
}

function inputError(input: PriceForexOperationInput): EngineError | null {
  return (
    instantError(input.at, "at") ??
    accountError(input.account) ??
    instrumentError(input.instrument, "instrument") ??
    sizeError(input) ??
    positiveDecimalError(input.entry, "entry") ??
    positiveDecimalError(input.stop, "stop") ??
    positiveDecimalError(input.target, "target")
  );
}

// A stop sits on the losing side of the entry and a target on the winning side, never on it.
function levelsError(
  side: Side,
  entry: Decimal,
  stop: Decimal | null,
  target: Decimal | null,
): EngineError | null {
  const losing = (level: Decimal): boolean => (side === "buy" ? level.lt(entry) : level.gt(entry));
  const winning = (level: Decimal): boolean => (side === "buy" ? level.gt(entry) : level.lt(entry));
  if (stop && !losing(stop)) {
    return invalidInput("stop", "the stop must be on the losing side of the entry");
  }
  if (target && !winning(target)) {
    return invalidInput("target", "the target must be on the winning side of the entry");
  }
  return null;
}

type Spread = { price: Decimal; pips: Decimal; source: "quote" | "settings" };

// ADR-0083 section 6: the data's spread comes before the setting.
function spreadOf(
  reading: ForexReading | null,
  spreadPips: DecimalString | undefined,
  pipSize: Decimal,
): Spread | null {
  if (reading?.spread) {
    return { price: reading.spread, pips: reading.spread.div(pipSize), source: "quote" };
  }
  if (spreadPips === undefined) return null;
  const pips = new Decimal(spreadPips);
  return { price: pips.times(pipSize), pips, source: "settings" };
}

function entryOf(
  given: DecimalString | undefined,
  reading: ForexReading | null,
): { price: Decimal; source: PriceSource } | null {
  if (given !== undefined) return { price: new Decimal(given), source: "given" };
  return reading ? { price: reading.price, source: reading.source } : null;
}

export function priceForexOperation(
  input: PriceForexOperationInput,
  provenanceBase: ProvenanceBase,
): Result<ForexOperationPricing> {
  const invalid = inputError(input);
  if (invalid) return err(invalid);

  const { view, at, instrument, side } = input;
  const currency = input.account.currency;
  const pair = instrument.pair;
  const referenced = referencedInstruments([pair], currency);
  const viewError = forexViewError(view, new Set(referenced), at);
  if (viewError) return err(viewError);

  const pipSize = pipSizeOf(instrument);
  const reading = readForexPrice(view, pair, at);
  const entryReading = entryOf(input.entry, reading);
  if (!entryReading) return err(insufficientForexData(at, [pair]));
  const entry = entryReading.price;
  const entryGiven = entryReading.source === "given";
  const stop = input.stop === undefined ? null : new Decimal(input.stop);
  const target = input.target === undefined ? null : new Decimal(input.target);
  const levels = levelsError(side, entry, stop, target);
  if (levels) return err(levels);

  const route = findConversionRoute(view, pair, currency, at);
  if (!route) {
    return err(insufficientForexData(at, conversionCandidates(quoteCurrencyOf(pair), currency)));
  }

  const spread = spreadOf(reading, instrument.spreadPips, pipSize);
  const readingUsed = !entryGiven || spread?.source === "quote";
  const stale: { session: SessionDate } | null =
    reading && readingUsed ? staleAt(reading.session, at) : null;

  const factor = conversionFactor(route, entry);
  const conversion = conversionSteps(
    route,
    { price: entry, pipSize, stale: entryGiven ? null : stale },
    at,
  );
  const spreadPrice = spread?.price ?? new Decimal(0);
  const basis = resolveMarginBasis(instrument);

  let units: Decimal;
  let sizing: { fraction: Decimal; capital: number; limitedBy: "risk" | "margin" } | null = null;
  switch (input.size.kind) {
    case "units":
      units = new Decimal(input.size.units);
      break;
    case "fixed_risk": {
      if (stop === null) return err(invalidInput("stop", "sizing by risk needs a stop"));
      const capital = input.size.capital;
      const fraction = new Decimal(input.size.fraction);
      const sized = unitsByRisk({
        budget: toMajorUnits(capital, currency).times(fraction),
        lossPerUnit: riskAmount(
          entry,
          stop,
          spreadPrice,
          new Decimal(1),
          conversionFactor(route, stop),
        ),
        capital: toMajorUnits(capital, currency),
        marginPerUnit: marginRequired(notionalAmount(new Decimal(1), entry, factor), basis),
        step: new Decimal(instrument.minimumTradeSize ?? forexDefaults.minimumTradeSize),
      });
      if (sized.units.isZero()) return err({ code: "unsizeable", reason: "unaffordable_budget" });
      if (sized.units.gt(MAX_FOREX_UNITS)) {
        return err(invalidInput("size", "the sized operation exceeds 100,000,000 units"));
      }
      units = sized.units;
      sizing = { fraction, capital, limitedBy: sized.limitedBy };
      break;
    }
  }

  const notional = notionalAmount(units, entry, factor);
  const money = accountMoneyAll(
    {
      pipValue: pipValueAmount(units, pipSize, factor),
      notional,
      margin: marginRequired(notional, basis),
      spreadCost: spread ? spreadCostAmount(spread.price, units, factor) : null,
      swapPerNight: instrument.swap
        ? swapNightAmount(instrument.swap, side, units, entry, pipSize, factor)
        : null,
      risk: stop
        ? riskAmount(entry, stop, spreadPrice, units, conversionFactor(route, stop))
        : null,
      reward: target
        ? rewardAmount(entry, target, spreadPrice, units, conversionFactor(route, target))
        : null,
      capital: sizing ? toMajorUnits(sizing.capital, currency) : null,
    },
    currency,
    "size",
  );
  if (!money.ok) return err(money.error);
  const figures = money.value;

  const notes: Note[] = [];
  if (stale) notes.push(stalePriceNote(pair, stale.session));
  notes.push(...staleStepNotes(conversion));
  if (!spread) notes.push(SPREAD_NOT_MODELED_NOTE);
  if (!instrument.swap) notes.push(SWAP_NOT_MODELED_NOTE);

  return {
    ok: true,
    value: {
      at,
      pair,
      side,
      units: units.toNumber() as ForexUnits,
      lots: lotsString(units),
      entry: forexPriceString(entry, pipSize),
      entrySource: entryReading.source,
      stale,
      stop: stop ? forexPriceString(stop, pipSize) : null,
      target: target ? forexPriceString(target, pipSize) : null,
      pipSize: pipSizeString(pipSize),
      stopPips: stop ? pipsString(entry.sub(stop).abs().div(pipSize)) : null,
      targetPips: target ? pipsString(target.sub(entry).abs().div(pipSize)) : null,
      pipValue: figures.pipValue,
      notional: figures.notional,
      margin: forexMargin(figures.margin, basis),
      spread:
        spread && figures.spreadCost
          ? { pips: pipsString(spread.pips), source: spread.source, cost: figures.spreadCost }
          : null,
      swapPerNight: figures.swapPerNight,
      risk: figures.risk,
      reward: figures.reward,
      rewardToRisk:
        figures.risk && figures.reward && figures.risk.minorUnits !== 0
          ? toDecimalString(
              new Decimal(figures.reward.minorUnits).div(figures.risk.minorUnits),
              RATIO_SCALE,
            )
          : null,
      sizing:
        sizing && figures.capital
          ? {
              fraction: toDecimalString(sizing.fraction, RATIO_SCALE),
              capital: figures.capital,
              limitedBy: sizing.limitedBy,
            }
          : null,
      conversion,
      notes: orderedNotes(notes),
      provenance: { ...provenanceBase, truncated: forexTruncation(view, referenced, at) },
    },
  };
}
