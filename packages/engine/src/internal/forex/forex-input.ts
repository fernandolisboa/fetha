import Decimal from "decimal.js";
import type { DecimalString, ForexAccount, ForexInstrument, Instant } from "@fetha/contracts";
import type { EngineError } from "../../api";
import { invalidInput } from "../errors";
import { instantMs } from "../instant";
import { isForexAccountCurrency, isForexPair } from "./currency";

const DECIMAL_PATTERN = /^-?(0|[1-9]\d*)(\.\d+)?$/;
// Longer than any price, rate or level a forex input needs; past it a caller's string would be
// re-parsed at every bar of a run at a cost the caller chooses.
export const MAX_DECIMAL_LENGTH = 32;
export const MAX_FOREX_UNITS = 100_000_000;

// ADR-0088: the DST rule is not stated before 1987, and the upper bound keeps every walk over
// dates finite.
const EARLIEST_FOREX_INSTANT_MS = Date.UTC(1987, 0, 1);
const END_OF_FOREX_INSTANTS_MS = Date.UTC(2100, 0, 1);

export function parseDecimalInput(value: string): Decimal | null {
  return value.length <= MAX_DECIMAL_LENGTH && DECIMAL_PATTERN.test(value)
    ? new Decimal(value)
    : null;
}

export function isForexUnitCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_FOREX_UNITS;
}

export function instantError(instant: Instant, path: string): EngineError | null {
  const ms = instantMs(instant);
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== instant) {
    return invalidInput(path, `not a valid instant: ${instant}`);
  }
  if (ms < EARLIEST_FOREX_INSTANT_MS) return invalidInput(path, "must not be before 1987-01-01");
  if (ms >= END_OF_FOREX_INSTANTS_MS) return invalidInput(path, "must not be after 2099-12-31");
  return null;
}

export function positiveDecimalError(
  value: DecimalString | undefined,
  path: string,
): EngineError | null {
  if (value === undefined) return null;
  const parsed = parseDecimalInput(value);
  return parsed?.gt(0) ? null : invalidInput(path, "must be a strictly positive decimal");
}

export function unitIntervalError(value: DecimalString, path: string): EngineError | null {
  const parsed = parseDecimalInput(value);
  return parsed?.gt(0) && parsed.lte(1)
    ? null
    : invalidInput(path, "must be greater than 0 and at most 1");
}

export function accountError(account: ForexAccount): EngineError | null {
  const currency: string = account.currency;
  if (!isForexAccountCurrency(currency)) {
    return invalidInput("account.currency", `not a supported account currency: ${currency}`);
  }
  return account.stopOutLevel === undefined
    ? null
    : unitIntervalError(account.stopOutLevel, "account.stopOutLevel");
}

function marginRuleError(instrument: ForexInstrument, path: string): EngineError | null {
  const rule = instrument.margin;
  if (!rule) return null;
  switch (rule.kind) {
    case "rate":
      return unitIntervalError(rule.rate, `${path}.margin.rate`);
    case "leverage": {
      const ratio = parseDecimalInput(rule.ratio);
      return ratio?.gte(1)
        ? null
        : invalidInput(`${path}.margin.ratio`, "leverage must be at least 1");
    }
  }
}

function swapError(instrument: ForexInstrument, path: string): EngineError | null {
  const swap = instrument.swap;
  if (!swap) return null;
  if (!parseDecimalInput(swap.long)) return invalidInput(`${path}.swap.long`, "not a decimal");
  if (!parseDecimalInput(swap.short)) return invalidInput(`${path}.swap.short`, "not a decimal");
  return null;
}

function rolloverNightsError(instrument: ForexInstrument, path: string): EngineError | null {
  const nights = instrument.rolloverNights;
  if (!nights) return null;
  for (const weekday of ["monday", "tuesday", "wednesday", "thursday", "friday"] as const) {
    const count = nights[weekday];
    if (!Number.isInteger(count) || count < 0 || count > 7) {
      return invalidInput(`${path}.rolloverNights.${weekday}`, "must be an integer from 0 to 7");
    }
  }
  return null;
}

export function instrumentError(instrument: ForexInstrument, path: string): EngineError | null {
  if (!isForexPair(instrument.pair)) {
    return invalidInput(`${path}.pair`, `not a forex pair: ${instrument.pair}`);
  }
  const pipSizeError = positiveDecimalError(instrument.pipSize, `${path}.pipSize`);
  if (pipSizeError) return pipSizeError;
  if (instrument.minimumTradeSize !== undefined && !isForexUnitCount(instrument.minimumTradeSize)) {
    return invalidInput(
      `${path}.minimumTradeSize`,
      "must be a whole number of units from 1 to 100,000,000",
    );
  }
  if (instrument.spreadPips !== undefined && !parseDecimalInput(instrument.spreadPips)?.gte(0)) {
    return invalidInput(`${path}.spreadPips`, "a spread must not be negative");
  }
  return (
    marginRuleError(instrument, path) ??
    swapError(instrument, path) ??
    rolloverNightsError(instrument, path)
  );
}
